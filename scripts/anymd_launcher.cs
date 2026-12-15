using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Reflection;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;

namespace AnymdLauncher
{
    internal static class Program
    {
        private static readonly ConcurrentDictionary<string, BucketEntry> BucketStore =
            new ConcurrentDictionary<string, BucketEntry>(StringComparer.OrdinalIgnoreCase);

        private sealed class BucketEntry
        {
            public string Json { get; set; }
            public string ETag { get; set; }
        }

        private static int GetFreePort()
        {
            var l = new TcpListener(IPAddress.Loopback, 0);
            l.Start();
            int port = ((IPEndPoint)l.LocalEndpoint).Port;
            l.Stop();
            return port;
        }

        private static string GetMimeType(string path)
        {
            string ext = Path.GetExtension(path).ToLowerInvariant();
            switch (ext)
            {
                case ".html": return "text/html; charset=utf-8";
                case ".js":
                case ".mjs": return "application/javascript; charset=utf-8";
                case ".css": return "text/css; charset=utf-8";
                case ".json":
                case ".webmanifest": return "application/json; charset=utf-8";
                case ".svg": return "image/svg+xml";
                case ".png": return "image/png";
                case ".jpg":
                case ".jpeg": return "image/jpeg";
                case ".ico": return "image/x-icon";
                default: return "application/octet-stream";
            }
        }

        private static Dictionary<string, byte[]> LoadEmbeddedDist()
        {
            var map = new Dictionary<string, byte[]>(StringComparer.OrdinalIgnoreCase);
            using (Stream stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("anymd.dist.zip"))
            {
                if (stream == null) return map;
                using (var archive = new ZipArchive(stream, ZipArchiveMode.Read))
                {
                    foreach (var entry in archive.Entries)
                    {
                        if (string.IsNullOrEmpty(entry.Name)) continue;
                        string key = entry.FullName.Replace('\\', '/').TrimStart('/');
                        using (var ms = new MemoryStream())
                        using (var es = entry.Open())
                        {
                            es.CopyTo(ms);
                            map[key] = ms.ToArray();
                        }
                    }
                }
            }
            return map;
        }

        [STAThread]
        private static int Main(string[] args)
        {
            bool headless = false;
            bool minimized = false;
            string host = "127.0.0.1";
            int requestedPort = 0;
            for (int i = 0; i < args.Length; i++)
            {
                if (string.Equals(args[i], "--headless", StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(args[i], "--server", StringComparison.OrdinalIgnoreCase))
                    headless = true;
                else if (string.Equals(args[i], "--minimized", StringComparison.OrdinalIgnoreCase))
                    minimized = true;
                else if (string.Equals(args[i], "--host", StringComparison.OrdinalIgnoreCase) && i + 1 < args.Length)
                    host = args[++i];
                else if (string.Equals(args[i], "--port", StringComparison.OrdinalIgnoreCase) && i + 1 < args.Length)
                    int.TryParse(args[++i], out requestedPort);
            }

            Mutex singleMutex = null;
            if (!headless && requestedPort == 0)
            {
                bool createdNew;
                singleMutex = new Mutex(true, @"Local\anyMD_SingleInstance_Mutex", out createdNew);
                if (!createdNew)
                {
                    Console.WriteLine("anyMD is already running.");
                    return 0;
                }
            }

            try
            {
                var assets = LoadEmbeddedDist();
                int port = requestedPort > 0 ? requestedPort : GetFreePort();
                string bindHost = host == "0.0.0.0" ? "+" : host;
                string prefix = string.Format("http://{0}:{1}/", bindHost, port);
                string displayUrl = string.Format("http://{0}:{1}", host, port);

                var listener = new HttpListener();
                listener.Prefixes.Add(prefix);
                listener.Start();

                Console.WriteLine("ANYMD_READY=" + displayUrl);
                Console.Out.Flush();

                if (!headless && !minimized)
                {
                    try { Process.Start(new ProcessStartInfo(displayUrl + "/") { UseShellExecute = true }); }
                    catch { /* Ignore browser launch failure */ }
                }

                var stopEvent = new ManualResetEventSlim(false);
                Console.CancelKeyPress += (s, e) =>
                {
                    e.Cancel = true;
                    stopEvent.Set();
                    try { listener.Stop(); } catch { }
                };

                if (headless)
                {
                    while (!stopEvent.IsSet && listener.IsListening)
                    {
                        HttpListenerContext ctx;
                        try { ctx = listener.GetContext(); }
                        catch { break; }

                        ThreadPool.QueueUserWorkItem(_ => HandleRequest(ctx, assets));
                    }
                    return 0;
                }

                var serverThread = new Thread(() =>
                {
                    while (!stopEvent.IsSet && listener.IsListening)
                    {
                        HttpListenerContext ctx;
                        try { ctx = listener.GetContext(); }
                        catch { break; }

                        ThreadPool.QueueUserWorkItem(_ => HandleRequest(ctx, assets));
                    }
                });
                serverThread.IsBackground = true;
                serverThread.Start();

                string baseUrl = displayUrl + "/";
                using (var bmp = new Bitmap(16, 16))
                using (var g = Graphics.FromImage(bmp))
                {
                    g.Clear(Color.FromArgb(30, 27, 75));
                    using (var brush = new SolidBrush(Color.FromArgb(139, 92, 246)))
                    {
                        g.FillEllipse(brush, 2, 2, 12, 12);
                    }
                    IntPtr hIcon = bmp.GetHicon();
                    using (var trayIcon = new NotifyIcon())
                    using (var menu = new ContextMenuStrip())
                    {
                        trayIcon.Icon = Icon.FromHandle(hIcon);
                        trayIcon.Text = "anyMD - Local Workspace (" + displayUrl + ")";
                        trayIcon.Visible = true;

                        var openItem = new ToolStripMenuItem("Open anyMD in Browser");
                        openItem.Click += (s, e) =>
                        {
                            try { Process.Start(new ProcessStartInfo(baseUrl) { UseShellExecute = true }); }
                            catch { }
                        };
                        var copyItem = new ToolStripMenuItem("Copy Local URL");
                        copyItem.Click += (s, e) =>
                        {
                            try { Clipboard.SetText(baseUrl); }
                            catch { }
                        };
                        var quitItem = new ToolStripMenuItem("Quit anyMD");
                        quitItem.Click += (s, e) =>
                        {
                            stopEvent.Set();
                            try { listener.Stop(); } catch { }
                            trayIcon.Visible = false;
                            Application.Exit();
                        };

                        menu.Items.Add(openItem);
                        menu.Items.Add(copyItem);
                        menu.Items.Add(new ToolStripSeparator());
                        menu.Items.Add(quitItem);
                        trayIcon.ContextMenuStrip = menu;
                        trayIcon.DoubleClick += (s, e) =>
                        {
                            try { Process.Start(new ProcessStartInfo(baseUrl) { UseShellExecute = true }); }
                            catch { }
                        };

                        Application.Run();
                    }
                }
                return 0;
            }
            finally
            {
                if (singleMutex != null)
                {
                    try { singleMutex.ReleaseMutex(); singleMutex.Dispose(); } catch { }
                }
            }
        }

        private static void HandleRequest(HttpListenerContext ctx, Dictionary<string, byte[]> assets)
        {
            var req = ctx.Request;
            var res = ctx.Response;
            res.AddHeader("Access-Control-Allow-Origin", "*");
            res.AddHeader("Access-Control-Allow-Methods", "GET, POST, PUT, OPTIONS");
            res.AddHeader("Access-Control-Allow-Headers", "Content-Type, If-None-Match");

            try
            {
                if (req.HttpMethod == "OPTIONS")
                {
                    res.StatusCode = 204;
                    res.Close();
                    return;
                }

                string path = (req.Url != null ? req.Url.AbsolutePath : "/").TrimEnd('/');
                if (string.IsNullOrEmpty(path)) path = "/";

                if (req.HttpMethod == "GET" && path == "/api/health")
                {
                    WriteJson(res, 200, "{\"status\":\"ok\",\"app\":\"anymd\"}");
                    return;
                }

                if (req.HttpMethod == "GET" && path == "/api/admin/nics")
            {
                var nics = new List<string>();
                try
                {
                    foreach (var ni in NetworkInterface.GetAllNetworkInterfaces())
                    {
                        if (ni.OperationalStatus != OperationalStatus.Up) continue;
                        var props = ni.GetIPProperties();
                        foreach (var ua in props.UnicastAddresses)
                        {
                            if (ua.Address.AddressFamily != AddressFamily.InterNetwork) continue;
                            var ip = ua.Address.ToString();
                            var bytes = ua.Address.GetAddressBytes();
                            bool isLoopback = IPAddress.IsLoopback(ua.Address);
                            bool isPrivate = isLoopback ||
                                bytes[0] == 10 ||
                                (bytes[0] == 172 && bytes[1] >= 16 && bytes[1] <= 31) ||
                                (bytes[0] == 192 && bytes[1] == 168) ||
                                (bytes[0] == 169 && bytes[1] == 254) ||
                                (bytes[0] == 100 && bytes[1] >= 64 && bytes[1] <= 127);
                            bool isPublic = !isPrivate;
                            var safeName = ni.Name.Replace("\\", "\\\\").Replace("\"", "\\\"");
                            nics.Add(string.Format(
                                "{{\"name\":\"{0}\",\"address\":\"{1}\",\"isLoopback\":{2},\"isPrivate\":{3},\"isPublic\":{4}}}",
                                safeName,
                                ip,
                                isLoopback ? "true" : "false",
                                isPrivate ? "true" : "false",
                                isPublic ? "true" : "false"
                            ));
                        }
                    }
                }
                catch { }
                WriteJson(res, 200, "{\"nics\":[" + string.Join(",", nics) + "]}");
                return;
            }

            if (req.HttpMethod == "GET" && path == "/api/v1/vaults")
                {
                    var items = new List<string>();
                    foreach (var kv in BucketStore)
                    {
                        items.Add(string.Format("{{\"vault_id\":\"{0}\",\"etag\":{1}}}", kv.Key, kv.Value.ETag));
                    }
                    WriteJson(res, 200, "{\"vaults\":[" + string.Join(",", items) + "]}");
                    return;
                }

                var m = Regex.Match(path, @"^/api/v1/vaults/([^/]+)/bucket$");
                if (m.Success)
                {
                    string vaultId = Uri.UnescapeDataString(m.Groups[1].Value);
                    if (req.HttpMethod == "PUT")
                    {
                        string body;
                        using (var sr = new StreamReader(req.InputStream, Encoding.UTF8))
                            body = sr.ReadToEnd();
                        var etagMatch = Regex.Match(body, "\"etag\"\\s*:\\s*\"([^\"]+)\"");
                        string etag = etagMatch.Success ? "\"" + etagMatch.Groups[1].Value + "\"" : "\"anymd-1\"";
                        BucketStore[vaultId] = new BucketEntry { Json = body, ETag = etag };
                        WriteJson(res, 200, "{\"ok\":true}");
                        return;
                    }
                    if (req.HttpMethod == "GET")
                    {
                        BucketEntry entry;
                        if (!BucketStore.TryGetValue(vaultId, out entry))
                        {
                            WriteJson(res, 404, "{\"error\":\"Vault not found\"}");
                            return;
                        }
                        string inm = req.Headers["If-None-Match"];
                        if (!string.IsNullOrEmpty(inm) && string.Equals(inm, entry.ETag, StringComparison.Ordinal))
                        {
                            res.StatusCode = 304;
                            res.AddHeader("ETag", entry.ETag);
                            res.Close();
                            return;
                        }
                        res.AddHeader("ETag", entry.ETag);
                        WriteJson(res, 200, entry.Json);
                        return;
                    }
                }

                string assetKey = path == "/" ? "index.html" : path.TrimStart('/');
                byte[] data;
                if (!assets.TryGetValue(assetKey, out data))
                {
                    if (!assets.TryGetValue("index.html", out data))
                    {
                        res.StatusCode = 404;
                        res.Close();
                        return;
                    }
                    assetKey = "index.html";
                }
                res.StatusCode = 200;
                res.ContentType = GetMimeType(assetKey);
                res.ContentLength64 = data.Length;
                res.OutputStream.Write(data, 0, data.Length);
                res.Close();
            }
            catch
            {
                try { res.StatusCode = 500; res.Close(); } catch { }
            }
        }

        private static void WriteJson(HttpListenerResponse res, int status, string json)
        {
            byte[] bytes = Encoding.UTF8.GetBytes(json);
            res.StatusCode = status;
            res.ContentType = "application/json; charset=utf-8";
            res.ContentLength64 = bytes.Length;
            res.OutputStream.Write(bytes, 0, bytes.Length);
            res.Close();
        }
    }
}
