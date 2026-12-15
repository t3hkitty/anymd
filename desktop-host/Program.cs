using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace AnymdHost
{
    internal static class Program
    {
        private const string StartupRegPath = @"Software\Microsoft\Windows\CurrentVersion\Run";
        private const string StartupValueName = "anyMD";

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool AttachConsole(int dwProcessId);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool AllocConsole();

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool FreeConsole();

        private static readonly ConcurrentDictionary<string, BucketEntry> BucketStore =
            new ConcurrentDictionary<string, BucketEntry>(StringComparer.OrdinalIgnoreCase);

        private static readonly ConcurrentDictionary<string, PendingItem> PendingStore =
            new ConcurrentDictionary<string, PendingItem>(StringComparer.OrdinalIgnoreCase);

        private static readonly ConcurrentQueue<string> AuditLogs = new ConcurrentQueue<string>();

        private static string FtsHostname = "";
        private static string FtsOsUser = "";
        private static List<string> FtsLocalIps = new List<string>();
        private static string FtsClaimToken = "";
        private static bool FtsCompleted = false;
        private static int AdminCount = 0;

        private static void InitFtsHostIdentity()
        {
            FtsHostname = Environment.MachineName;
            FtsOsUser = Environment.UserName;
            FtsLocalIps = new List<string>();
            FtsLocalIps.Add("127.0.0.1");
            try
            {
                foreach (var ni in NetworkInterface.GetAllNetworkInterfaces())
                {
                    if (ni.OperationalStatus != OperationalStatus.Up) continue;
                    foreach (var ua in ni.GetIPProperties().UnicastAddresses)
                    {
                        if (ua.Address.AddressFamily == AddressFamily.InterNetwork)
                        {
                            string ip = ua.Address.ToString();
                            if (!FtsLocalIps.Contains(ip)) FtsLocalIps.Add(ip);
                        }
                    }
                }
            }
            catch { }
            FtsClaimToken = Guid.NewGuid().ToString("N");
            FtsCompleted = false;
            AdminCount = 0;
            try
            {
                string dir = Path.Combine(Directory.GetCurrentDirectory(), ".anymd");
                Directory.CreateDirectory(dir);
                string yaml = string.Format(
                    "hostname: \"{0}\"\nos_user: \"{1}\"\nfts_completed: false\ncaptured_at: \"{2}\"\n",
                    FtsHostname.Replace("\"", "\\\""),
                    FtsOsUser.Replace("\"", "\\\""),
                    DateTime.UtcNow.ToString("o"));
                File.WriteAllText(Path.Combine(dir, "fts-host.yaml"), yaml, Encoding.UTF8);
            }
            catch { }
        }

        private sealed class PendingItem
        {
            public string ChangeId { get; set; }
            public string TargetType { get; set; }
            public string ProposedBy { get; set; }
            public string Payload { get; set; }
            public string CreatedAt { get; set; }
        }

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

        private static Icon CreatePurpleIcon()
        {
            using (var bmp = new Bitmap(32, 32))
            using (var g = Graphics.FromImage(bmp))
            {
                g.SmoothingMode = SmoothingMode.AntiAlias;
                g.Clear(Color.Transparent);
                using (var bgBrush = new SolidBrush(Color.FromArgb(30, 27, 75)))
                {
                    g.FillEllipse(bgBrush, 1, 1, 30, 30);
                }
                using (var ringPen = new Pen(Color.FromArgb(139, 92, 246), 2.5f))
                {
                    g.DrawEllipse(ringPen, 2, 2, 28, 28);
                }
                using (var font = new Font("Segoe UI", 12f, FontStyle.Bold, GraphicsUnit.Pixel))
                using (var textBrush = new SolidBrush(Color.FromArgb(196, 181, 253)))
                {
                    var sf = new StringFormat();
                    sf.Alignment = StringAlignment.Center;
                    sf.LineAlignment = StringAlignment.Center;
                    g.DrawString("MD", font, textBrush, new RectangleF(0, 0, 32, 32), sf);
                }
                return Icon.FromHandle(bmp.GetHicon());
            }
        }

        private static void OpenUrlInDefaultBrowser(string url)
        {
            try
            {
                string progId = null;
                using (var ucKey = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\Shell\Associations\UrlAssociations\https\UserChoice", false))
                {
                    if (ucKey != null) progId = ucKey.GetValue("ProgId") as string;
                }
                if (!string.IsNullOrEmpty(progId))
                {
                    using (var cmdKey = Registry.ClassesRoot.OpenSubKey(progId + @"\shell\open\command", false))
                    {
                        string cmd = cmdKey != null ? cmdKey.GetValue(null) as string : null;
                        if (!string.IsNullOrEmpty(cmd))
                        {
                            string exe = null;
                            if (cmd.StartsWith("\""))
                            {
                                int endQuote = cmd.IndexOf('"', 1);
                                if (endQuote > 1) exe = cmd.Substring(1, endQuote - 1);
                            }
                            else
                            {
                                int spaceIdx = cmd.IndexOf(' ');
                                exe = spaceIdx > 0 ? cmd.Substring(0, spaceIdx) : cmd;
                            }
                            if (!string.IsNullOrEmpty(exe) && File.Exists(exe))
                            {
                                Process.Start(new ProcessStartInfo(exe, "\"" + url + "\"") { UseShellExecute = false });
                                return;
                            }
                        }
                    }
                }
            }
            catch { }

            try
            {
                using (var ffKey = Registry.LocalMachine.OpenSubKey(@"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\firefox.exe", false))
                {
                    string ffPath = ffKey != null ? ffKey.GetValue(null) as string : null;
                    if (!string.IsNullOrEmpty(ffPath) && File.Exists(ffPath))
                    {
                        Process.Start(new ProcessStartInfo(ffPath, "\"" + url + "\"") { UseShellExecute = false });
                        return;
                    }
                }
            }
            catch { }

            string defaultFirefox = @"C:\Program Files\Mozilla Firefox\firefox.exe";
            if (File.Exists(defaultFirefox))
            {
                try { Process.Start(new ProcessStartInfo(defaultFirefox, "\"" + url + "\"") { UseShellExecute = false }); }
                catch { }
            }
        }

        private static void ReadLocalServerSettings(out bool alwaysOpenGithub, out string githubPagesUrl)
        {
            alwaysOpenGithub = false;
            githubPagesUrl = "https://t3hkitty.github.io/anymd/";
            string[] candidates = new string[]
            {
                Path.Combine(Directory.GetCurrentDirectory(), ".anymd", "server.yaml"),
                Path.Combine(AppDomain.CurrentDomain.BaseDirectory, ".anymd", "server.yaml")
            };
            foreach (string path in candidates)
            {
                if (!File.Exists(path)) continue;
                try
                {
                    foreach (string rawLine in File.ReadAllLines(path))
                    {
                        string line = rawLine.Trim();
                        if (line.StartsWith("always_open_github:", StringComparison.OrdinalIgnoreCase))
                        {
                            string val = line.Substring("always_open_github:".Length).Trim().Trim('"', '\'');
                            bool parsed;
                            if (bool.TryParse(val, out parsed)) alwaysOpenGithub = parsed;
                        }
                        else if (line.StartsWith("github_pages_url:", StringComparison.OrdinalIgnoreCase))
                        {
                            string val = line.Substring("github_pages_url:".Length).Trim().Trim('"', '\'');
                            if (val.StartsWith("http://", StringComparison.OrdinalIgnoreCase) ||
                                val.StartsWith("https://", StringComparison.OrdinalIgnoreCase))
                            {
                                githubPagesUrl = val.EndsWith("/") ? val : val + "/";
                            }
                        }
                    }
                    break;
                }
                catch { }
            }
        }

        private static string BuildGithubLaunchUrl(string pagesUrl, string localServerUrl)
        {
            string basePages = string.IsNullOrEmpty(pagesUrl) ? "https://t3hkitty.github.io/anymd/" : pagesUrl;
            string sep = basePages.Contains("?") ? "&" : "?";
            return basePages + sep + "server=" + Uri.EscapeDataString(localServerUrl);
        }

        private static bool IsStartupEnabled()
        {
            try
            {
                using (var key = Registry.CurrentUser.OpenSubKey(StartupRegPath, false))
                {
                    return key != null && key.GetValue(StartupValueName) != null;
                }
            }
            catch { return false; }
        }

        private static void SetStartupEnabled(bool enabled)
        {
            try
            {
                using (var key = Registry.CurrentUser.OpenSubKey(StartupRegPath, true))
                {
                    if (key == null) return;
                    if (enabled)
                    {
                        string exePath = Application.ExecutablePath;
                        key.SetValue(StartupValueName, "\"" + exePath + "\" --minimized");
                    }
                    else
                    {
                        key.DeleteValue(StartupValueName, false);
                    }
                }
            }
            catch { }
        }

        [STAThread]
        private static int Main(string[] args)
        {
            bool serverMode = false;
            bool minimized = false;
            string host = "127.0.0.1";
            int requestedPort = 0;
            for (int i = 0; i < args.Length; i++)
            {
                if (string.Equals(args[i], "--headless", StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(args[i], "--server", StringComparison.OrdinalIgnoreCase))
                    serverMode = true;
                else if (string.Equals(args[i], "--minimized", StringComparison.OrdinalIgnoreCase))
                    minimized = true;
                else if (string.Equals(args[i], "--host", StringComparison.OrdinalIgnoreCase) && i + 1 < args.Length)
                    host = args[++i];
                else if (string.Equals(args[i], "--port", StringComparison.OrdinalIgnoreCase) && i + 1 < args.Length)
                    int.TryParse(args[++i], out requestedPort);
            }

            Mutex singleMutex = null;
            EventWaitHandle restoreEvent = null;
            if (!serverMode && requestedPort == 0)
            {
                bool createdNew;
                try
                {
                    singleMutex = new Mutex(true, @"Global\anyMD_SingleInstance_Mutex", out createdNew);
                }
                catch
                {
                    singleMutex = new Mutex(true, @"Local\anyMD_SingleInstance_Mutex", out createdNew);
                }

                try
                {
                    restoreEvent = new EventWaitHandle(false, EventResetMode.AutoReset, @"Global\anyMD_RestoreWindow_Event");
                }
                catch
                {
                    restoreEvent = new EventWaitHandle(false, EventResetMode.AutoReset, @"Local\anyMD_RestoreWindow_Event");
                }

                if (!createdNew)
                {
                    try { restoreEvent.Set(); } catch { }
                    return 0;
                }
            }

            try
            {
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);

                var assets = LoadEmbeddedDist();
                InitFtsHostIdentity();
                int port = requestedPort > 0 ? requestedPort : GetFreePort();
                string bindHost = host == "0.0.0.0" ? "+" : host;
                string prefix = string.Format("http://{0}:{1}/", bindHost, port);
                string displayUrl = string.Format("http://{0}:{1}", host, port);
                string baseUrl = displayUrl + "/";

                var listener = new HttpListener();
                listener.Prefixes.Add(prefix);
                listener.Start();

                var stopEvent = new ManualResetEventSlim(false);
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

                if (serverMode)
                {
                    if (!AttachConsole(-1)) AllocConsole();
                    Console.WriteLine("+------------------------------------------------------------------+");
                    Console.WriteLine("| anyMD Server Running: " + displayUrl.PadRight(42) + " |");
                    Console.WriteLine("| Press Ctrl+Q to detach to background tray | Press Ctrl+C to stop |");
                    Console.WriteLine("+------------------------------------------------------------------+");
                    Console.Out.Flush();

                    bool detachedToTray = false;
                    Console.CancelKeyPress += (s, e) =>
                    {
                        e.Cancel = true;
                        stopEvent.Set();
                        try { listener.Stop(); } catch { }
                    };

                    while (!stopEvent.IsSet && listener.IsListening)
                    {
                        try
                        {
                            if (Console.KeyAvailable)
                            {
                                var key = Console.ReadKey(true);
                                if ((key.Modifiers & ConsoleModifiers.Control) != 0 && key.Key == ConsoleKey.Q)
                                {
                                    detachedToTray = true;
                                    FreeConsole();
                                    break;
                                }
                            }
                        }
                        catch { }
                        Thread.Sleep(100);
                    }

                    if (!detachedToTray)
                    {
                        return 0;
                    }
                    minimized = true;
                }

                RunGuiHost(baseUrl, displayUrl, minimized, listener, stopEvent, restoreEvent);
                return 0;
            }
            finally
            {
                if (restoreEvent != null)
                {
                    try { restoreEvent.Dispose(); } catch { }
                }
                if (singleMutex != null)
                {
                    try { singleMutex.ReleaseMutex(); singleMutex.Dispose(); } catch { }
                }
            }
        }

        private static void RunGuiHost(
            string baseUrl,
            string displayUrl,
            bool startMinimized,
            HttpListener listener,
            ManualResetEventSlim stopEvent,
            EventWaitHandle restoreEvent)
        {
            bool alwaysOpenGithub;
            string githubPagesUrl;
            ReadLocalServerSettings(out alwaysOpenGithub, out githubPagesUrl);

            Icon appIcon = CreatePurpleIcon();
            Form splash = null;
            if (!startMinimized && !alwaysOpenGithub)
            {
                splash = new Form();
                splash.FormBorderStyle = FormBorderStyle.None;
                splash.StartPosition = FormStartPosition.CenterScreen;
                splash.Size = new Size(440, 170);
                splash.BackColor = Color.FromArgb(21, 18, 33);
                splash.Icon = appIcon;
                splash.TopMost = true;

                var titleLbl = new Label();
                titleLbl.Text = "anyMD";
                titleLbl.ForeColor = Color.FromArgb(196, 181, 253);
                titleLbl.Font = new Font("Segoe UI", 20f, FontStyle.Bold);
                titleLbl.AutoSize = false;
                titleLbl.TextAlign = ContentAlignment.MiddleCenter;
                titleLbl.Dock = DockStyle.Top;
                titleLbl.Height = 76;

                var subLbl = new Label();
                subLbl.Text = "Starting anyMD local vault & sidecar service...";
                subLbl.ForeColor = Color.FromArgb(226, 232, 240);
                subLbl.Font = new Font("Segoe UI", 10f, FontStyle.Regular);
                subLbl.AutoSize = false;
                subLbl.TextAlign = ContentAlignment.TopCenter;
                subLbl.Dock = DockStyle.Fill;

                splash.Controls.Add(subLbl);
                splash.Controls.Add(titleLbl);
                splash.Show();
                Application.DoEvents();
            }

            var mainForm = new Form();
            mainForm.Text = "anyMD";
            mainForm.Size = new Size(1280, 840);
            mainForm.StartPosition = FormStartPosition.CenterScreen;
            mainForm.BackColor = Color.FromArgb(13, 11, 20);
            mainForm.Icon = appIcon;

            var webView = new WebView2();
            webView.Dock = DockStyle.Fill;
            mainForm.Controls.Add(webView);

            bool allowExit = false;

            Action restoreWindow = () =>
            {
                if (mainForm.InvokeRequired)
                {
                    mainForm.BeginInvoke(new Action(() =>
                    {
                        if (!mainForm.Visible) mainForm.Show();
                        if (mainForm.WindowState == FormWindowState.Minimized)
                            mainForm.WindowState = FormWindowState.Normal;
                        mainForm.Activate();
                    }));
                }
                else
                {
                    if (!mainForm.Visible) mainForm.Show();
                    if (mainForm.WindowState == FormWindowState.Minimized)
                        mainForm.WindowState = FormWindowState.Normal;
                    mainForm.Activate();
                }
            };

            if (restoreEvent != null)
            {
                var restoreThread = new Thread(() =>
                {
                    while (!stopEvent.IsSet)
                    {
                        try
                        {
                            if (restoreEvent.WaitOne(500))
                            {
                                restoreWindow();
                            }
                        }
                        catch { break; }
                    }
                });
                restoreThread.IsBackground = true;
                restoreThread.Start();
            }

            var trayIcon = new NotifyIcon();
            trayIcon.Icon = appIcon;
            trayIcon.Text = "anyMD - Running on " + displayUrl.Replace("http://", "");
            trayIcon.Visible = true;

            var menu = new ContextMenuStrip();
            var openItem = new ToolStripMenuItem("Open UI");
            openItem.Font = new Font(openItem.Font, FontStyle.Bold);
            openItem.Click += (s, e) => restoreWindow();

            var openBrowserItem = new ToolStripMenuItem("Open in Browser");
            openBrowserItem.Click += (s, e) => OpenUrlInDefaultBrowser(baseUrl);

            var openGithubItem = new ToolStripMenuItem("Open from GitHub");
            openGithubItem.Click += (s, e) =>
            {
                OpenUrlInDefaultBrowser(BuildGithubLaunchUrl(githubPagesUrl, displayUrl));
            };

            var logsItem = new ToolStripMenuItem("Logs");
            logsItem.Click += (s, e) =>
            {
                restoreWindow();
                try
                {
                    if (webView.CoreWebView2 != null)
                    {
                        webView.CoreWebView2.ExecuteScriptAsync("window.location.hash='#diagnostics'; window.dispatchEvent(new CustomEvent('anymd:open-diagnostics'));");
                    }
                }
                catch { }
            };

            var startupItem = new ToolStripMenuItem("Run at Startup");
            startupItem.CheckOnClick = true;
            startupItem.Checked = IsStartupEnabled();
            startupItem.Click += (s, e) => SetStartupEnabled(startupItem.Checked);

            var exitItem = new ToolStripMenuItem("Exit");
            exitItem.Click += (s, e) =>
            {
                allowExit = true;
                stopEvent.Set();
                try { listener.Stop(); } catch { }
                try { trayIcon.Visible = false; trayIcon.Dispose(); } catch { }
                try { webView.Dispose(); } catch { }
                Application.Exit();
            };

            menu.Items.Add(openItem);
            menu.Items.Add(openBrowserItem);
            menu.Items.Add(openGithubItem);
            menu.Items.Add(logsItem);
            menu.Items.Add(startupItem);
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add(exitItem);

            trayIcon.ContextMenuStrip = menu;
            trayIcon.Click += (s, e) =>
            {
                var me = e as MouseEventArgs;
                if (me == null || me.Button == MouseButtons.Left) restoreWindow();
            };
            trayIcon.DoubleClick += (s, e) => restoreWindow();

            mainForm.FormClosing += (s, e) =>
            {
                if (!allowExit && e.CloseReason == CloseReason.UserClosing)
                {
                    e.Cancel = true;
                    mainForm.Hide();
                }
            };

            mainForm.Shown += async (s, e) =>
            {
                try
                {
                    string userData = Path.Combine(
                        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                        "anyMD",
                        "WebView2");
                    Directory.CreateDirectory(userData);
                    var env = await CoreWebView2Environment.CreateAsync(null, userData);
                    await webView.EnsureCoreWebView2Async(env);
                    webView.CoreWebView2.Navigate(baseUrl);
                }
                catch
                {
                    // WebView2 runtime missing fallback
                }
                finally
                {
                    if (splash != null && !splash.IsDisposed)
                    {
                        splash.Close();
                        splash.Dispose();
                    }
                }
            };

            if (startMinimized)
            {
                if (splash != null) { splash.Close(); splash.Dispose(); }
                Application.Run();
            }
            else if (alwaysOpenGithub)
            {
                if (splash != null) { splash.Close(); splash.Dispose(); }
                OpenUrlInDefaultBrowser(BuildGithubLaunchUrl(githubPagesUrl, displayUrl));
                Application.Run();
            }
            else
            {
                Application.Run(mainForm);
            }
        }

        private static void HandleRequest(HttpListenerContext ctx, Dictionary<string, byte[]> assets)
        {
            var req = ctx.Request;
            var res = ctx.Response;
            try
            {
                string origin = req.Headers["Origin"];
                if (!string.IsNullOrEmpty(origin) &&
                    Regex.IsMatch(origin, @"^(http://(127\.0\.0\.1|localhost)(:\d+)?|https://[a-zA-Z0-9-]+\.github\.io)$"))
                {
                    res.Headers["Access-Control-Allow-Origin"] = origin;
                    res.Headers["Vary"] = "Origin";
                    res.Headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS";
                    res.Headers["Access-Control-Allow-Headers"] = "Content-Type, X-AnyMD-Signature, X-AnyMD-KeyId, X-AnyMD-Admin-Pubkey, X-AnyMD-Timestamp, X-AnyMD-Nonce";
                }
                if (req.HttpMethod == "OPTIONS")
                {
                    res.StatusCode = 204;
                    return;
                }

                string path = req.Url != null ? req.Url.AbsolutePath : "/";

                if (req.HttpMethod == "GET" &&
                    (string.Equals(path, "/anymdadmin", StringComparison.OrdinalIgnoreCase) ||
                     string.Equals(path, "/admin", StringComparison.OrdinalIgnoreCase)))
                {
                    res.StatusCode = 302;
                    res.RedirectLocation = "/?admin=1";
                    return;
                }

                if (req.HttpMethod == "GET" && path == "/api/health")
                {
                    WriteJson(res, 200, "{\"ok\":true,\"app\":\"anymd\"}");
                    return;
                }

                if (req.HttpMethod == "GET" && path == "/api/admin/state")
                {
                    bool isLoopback = req.RemoteEndPoint != null && IPAddress.IsLoopback(req.RemoteEndPoint.Address);
                    bool ftsRequired = !FtsCompleted && AdminCount == 0;
                    if (isLoopback)
                    {
                        var ipJson = new List<string>();
                        foreach (var ip in FtsLocalIps) ipJson.Add("\"" + ip + "\"");
                        WriteJson(res, 200, string.Format(
                            "{{\"ok\":true,\"fts_required\":{0},\"claim_allowed\":true,\"hostname\":\"{1}\",\"os_user\":\"{2}\",\"local_ips\":[{3}],\"fts_claim_token\":\"{4}\",\"lan_only_no_cloud\":false,\"exposed_folders\":[\"accounting\",\"inventory\",\"operations\",\"general\"],\"pending_count\":{5},\"admin_count\":{6},\"rclone_remotes\":[]}}",
                            ftsRequired ? "true" : "false",
                            FtsHostname.Replace("\\", "\\\\").Replace("\"", "\\\""),
                            FtsOsUser.Replace("\\", "\\\\").Replace("\"", "\\\""),
                            string.Join(",", ipJson),
                            FtsClaimToken,
                            PendingStore.Count,
                            AdminCount));
                    }
                    else
                    {
                        WriteJson(res, 200, string.Format(
                            "{{\"ok\":true,\"fts_required\":{0},\"claim_allowed\":false,\"lan_only_no_cloud\":false,\"exposed_folders\":[\"accounting\",\"inventory\",\"operations\",\"general\"],\"pending_count\":{1},\"admin_count\":{2},\"rclone_remotes\":[]}}",
                            ftsRequired ? "true" : "false",
                            PendingStore.Count,
                            AdminCount));
                    }
                    return;
                }

                if (req.HttpMethod == "POST" && path == "/api/admin/fts-claim")
                {
                    bool isLoopback = req.RemoteEndPoint != null && IPAddress.IsLoopback(req.RemoteEndPoint.Address);
                    if (!isLoopback)
                    {
                        AuditLogs.Enqueue("[warn] 403 non-loopback FTS claim rejected");
                        WriteJson(res, 403, "{\"error\":\"First-Time Admin Setup can only be claimed from the local host machine.\"}");
                        return;
                    }
                    if (FtsCompleted || AdminCount > 0)
                    {
                        WriteJson(res, 409, "{\"error\":\"First-Time Admin Setup already completed.\"}");
                        return;
                    }
                    FtsCompleted = true;
                    AdminCount = 1;
                    FtsClaimToken = "";
                    AuditLogs.Enqueue(string.Format("[info] FTS claimed on {0} ({1})", FtsHostname, FtsOsUser));
                    WriteJson(res, 200, "{\"ok\":true,\"fts_completed\":true,\"admin_count\":1}");
                    return;
                }

                if (req.HttpMethod == "GET" && path == "/api/admin/pending")
                {
                    var items = new List<string>();
                    foreach (var kv in PendingStore)
                    {
                        items.Add(string.Format(
                            "{{\"change_id\":\"{0}\",\"target_type\":\"{1}\",\"proposed_by_pubkey\":\"{2}\",\"created_at\":\"{3}\"}}",
                            kv.Value.ChangeId, kv.Value.TargetType, kv.Value.ProposedBy, kv.Value.CreatedAt));
                    }
                    WriteJson(res, 200, "{\"pending\":[" + string.Join(",", items) + "]}");
                    return;
                }

                if (req.HttpMethod == "POST" &&
                    (path == "/api/admin/config" || path == "/api/admin/folders" ||
                     path == "/api/admin/folder-schema" || path == "/api/admin/admins" ||
                     path == "/api/admin/extensions"))
                {
                    string pubkey = req.Headers["X-AnyMD-Admin-Pubkey"];
                    if (string.IsNullOrEmpty(pubkey)) pubkey = "local-loopback-admin";
                    string body = "";
                    using (var reader = new StreamReader(req.InputStream, req.ContentEncoding ?? Encoding.UTF8))
                    {
                        body = reader.ReadToEnd();
                    }
                    string id = "chg-" + DateTime.UtcNow.Ticks.ToString();
                    var item = new PendingItem
                    {
                        ChangeId = id,
                        TargetType = path.Substring("/api/admin/".Length),
                        ProposedBy = pubkey,
                        Payload = body,
                        CreatedAt = DateTime.UtcNow.ToString("o")
                    };
                    PendingStore[id] = item;
                    AuditLogs.Enqueue(string.Format("[info] staged {0} ({1}) by {2}", id, item.TargetType, pubkey));
                    WriteJson(res, 200, string.Format("{{\"ok\":true,\"change_id\":\"{0}\",\"staged\":true}}", id));
                    return;
                }

                var approveMatch = Regex.Match(path, @"^/api/admin/pending/([^/]+)/approve$");
                if (req.HttpMethod == "POST" && approveMatch.Success)
                {
                    string id = Uri.UnescapeDataString(approveMatch.Groups[1].Value);
                    string approver = req.Headers["X-AnyMD-Admin-Pubkey"];
                    if (string.IsNullOrEmpty(approver)) approver = "local-loopback-admin";
                    PendingItem item;
                    if (!PendingStore.TryGetValue(id, out item))
                    {
                        WriteJson(res, 404, "{\"error\":\"Pending change not found\"}");
                        return;
                    }
                    if (string.Equals(item.ProposedBy, approver, StringComparison.OrdinalIgnoreCase))
                    {
                        AuditLogs.Enqueue(string.Format("[warn] 403 self-approval blocked for {0} by {1}", id, approver));
                        WriteJson(res, 403, "{\"error\":\"Dual approval requires a distinct second admin\"}");
                        return;
                    }
                    PendingItem removed;
                    PendingStore.TryRemove(id, out removed);
                    AuditLogs.Enqueue(string.Format("[info] approved {0} by {1}", id, approver));
                    WriteJson(res, 200, "{\"ok\":true,\"committed\":true}");
                    return;
                }

                var rejectMatch = Regex.Match(path, @"^/api/admin/pending/([^/]+)/reject$");
                if (req.HttpMethod == "POST" && rejectMatch.Success)
                {
                    string id = Uri.UnescapeDataString(rejectMatch.Groups[1].Value);
                    PendingItem removed;
                    PendingStore.TryRemove(id, out removed);
                    AuditLogs.Enqueue(string.Format("[info] rejected {0}", id));
                    WriteJson(res, 200, "{\"ok\":true,\"rejected\":true}");
                    return;
                }

                if (req.HttpMethod == "GET" && path == "/api/admin/logs")
                {
                    var list = new List<string>();
                    foreach (var l in AuditLogs)
                    {
                        list.Add("\"" + l.Replace("\\", "\\\\").Replace("\"", "\\\"") + "\"");
                    }
                    WriteJson(res, 200, "{\"logs\":[" + string.Join(",", list) + "]}");
                    return;
                }

                if (req.HttpMethod == "POST" && path == "/api/admin/backup-zip")
                {
                    WriteJson(res, 200, "{\"ok\":true,\"backup\":\"anymd-backup.zip\"}");
                    return;
                }

                if (path.StartsWith("/api/vault/", StringComparison.OrdinalIgnoreCase) && path.Contains(".."))
                {
                    WriteJson(res, 403, "{\"error\":\"Path traversal rejected\"}");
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
                    if (req.HttpMethod == "POST")
                    {
                        using (var reader = new StreamReader(req.InputStream, req.ContentEncoding ?? Encoding.UTF8))
                        {
                            string body = reader.ReadToEnd();
                            string etag = "\"" + DateTime.UtcNow.Ticks.ToString() + "\"";
                            BucketStore[vaultId] = new BucketEntry { Json = body, ETag = etag };
                            res.Headers["ETag"] = etag;
                            WriteJson(res, 200, "{\"ok\":true}");
                        }
                        return;
                    }
                    if (req.HttpMethod == "GET")
                    {
                        BucketEntry entry;
                        if (!BucketStore.TryGetValue(vaultId, out entry))
                        {
                            WriteJson(res, 404, "{\"error\":\"Bucket not compiled\"}");
                            return;
                        }
                        res.Headers["ETag"] = entry.ETag;
                        WriteJson(res, 200, entry.Json);
                        return;
                    }
                }

                string rel = path.TrimStart('/');
                if (string.IsNullOrEmpty(rel)) rel = "index.html";
                byte[] payload;
                if (!assets.TryGetValue(rel, out payload))
                {
                    assets.TryGetValue("index.html", out payload);
                    rel = "index.html";
                }

                if (payload == null)
                {
                    res.StatusCode = 404;
                    return;
                }

                res.StatusCode = 200;
                res.ContentType = GetMimeType(rel);
                res.ContentLength64 = payload.Length;
                res.OutputStream.Write(payload, 0, payload.Length);
            }
            catch
            {
                try { res.StatusCode = 500; } catch { }
            }
            finally
            {
                try { res.OutputStream.Close(); } catch { }
            }
        }

        private static void WriteJson(HttpListenerResponse res, int statusCode, string json)
        {
            byte[] buf = Encoding.UTF8.GetBytes(json);
            res.StatusCode = statusCode;
            res.ContentType = "application/json; charset=utf-8";
            res.ContentLength64 = buf.Length;
            res.OutputStream.Write(buf, 0, buf.Length);
        }
    }
}
