package net.artkitty.anymd.sync

import android.content.Context
import net.artkitty.anymd.listeners.DeviceVaultWriter
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.Executors

class EmbeddedServer(private val context: Context) {
    private var serverSocket: ServerSocket? = null
    private val executor = Executors.newCachedThreadPool()
    @Volatile
    private var running = false
    private val port = 5174

    fun start() {
        if (running) return
        running = true
        executor.execute {
            try {
                val ss = ServerSocket(port)
                serverSocket = ss
                while (running && !ss.isClosed) {
                    val client = ss.accept()
                    executor.execute { handleClient(client) }
                }
            } catch (e: Exception) {
                if (running) e.printStackTrace()
            }
        }
    }

    fun stop() {
        running = false
        try {
            serverSocket?.close()
        } catch (_: Exception) {
        }
        serverSocket = null
    }

    private fun handleClient(socket: Socket) {
        socket.use { s ->
            try {
                val reader = BufferedReader(InputStreamReader(s.getInputStream(), Charsets.UTF_8))
                val requestLine = reader.readLine() ?: return
                val parts = requestLine.split(" ")
                val method = parts.getOrNull(0) ?: ""
                val path = parts.getOrNull(1) ?: ""

                var contentLength = 0
                var line = reader.readLine()
                while (!line.isNullOrEmpty()) {
                    if (line.startsWith("Content-Length:", ignoreCase = true)) {
                        contentLength = line.substringAfter(":").trim().toIntOrNull() ?: 0
                    }
                    line = reader.readLine()
                }

                val out = s.getOutputStream()
                if (method == "POST" && path.startsWith("/webhook")) {
                    val bodyChars = CharArray(contentLength.coerceAtLeast(0))
                    if (contentLength > 0) {
                        var readTotal = 0
                        while (readTotal < contentLength) {
                            val r = reader.read(bodyChars, readTotal, contentLength - readTotal)
                            if (r <= 0) break
                            readTotal += r
                        }
                    }
                    val body = String(bodyChars)
                    val writer = DeviceVaultWriter(context)
                    writer.writeDailyNote("- [Webhook Server Received]: $body")

                    val resp = "{\"status\":\"ok\"}"
                    val http = "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: ${resp.length}\r\nConnection: close\r\n\r\n$resp"
                    out.write(http.toByteArray(Charsets.UTF_8))
                } else {
                    val http = "HTTP/1.1 405 Method Not Allowed\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
                    out.write(http.toByteArray(Charsets.UTF_8))
                }
                out.flush()
            } catch (e: Exception) {
                e.printStackTrace()
            }
        }
    }
}
