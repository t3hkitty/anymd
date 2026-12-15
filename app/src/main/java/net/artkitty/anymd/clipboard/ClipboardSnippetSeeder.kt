package net.artkitty.anymd.clipboard

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.net.Uri
import androidx.documentfile.provider.DocumentFile
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.format.DateTimeFormatter

data class MdSnippet(
    val title: String,
    val trigger: String,
    val pinned: Boolean,
    val body: String
)

object ClipboardSnippetSeeder {

    private val zkFormatter = DateTimeFormatter.ofPattern("yyyyMMdd-HHmm")

    suspend fun loadSnippetsFromVault(context: Context, treeUri: Uri): List<MdSnippet> =
        withContext(Dispatchers.IO) {
            val root = DocumentFile.fromTreeUri(context, treeUri) ?: return@withContext emptyList()
            val snippetsDir = root.findFile("snippets") ?: return@withContext emptyList()

            snippetsDir.listFiles()
                .filter { it.isFile && (it.name?.endsWith(".md") == true) }
                .sortedBy { it.name?.lowercase() }
                .mapNotNull { file ->
                    val raw = context.contentResolver.openInputStream(file.uri)
                        ?.bufferedReader(Charsets.UTF_8)?.use { it.readText() }
                        ?: return@mapNotNull null
                    parseSnippet(file.name!!.removeSuffix(".md"), raw)
                }
        }

    fun parseSnippet(fallbackTitle: String, raw: String): MdSnippet {
        var title = fallbackTitle
        var trigger = ""
        var pinned = false
        var body = raw

        if (raw.startsWith("---\n") || raw.startsWith("---\r\n")) {
            val parts = raw.split(Regex("\\r?\\n---\\r?\\n"), limit = 2)
            if (parts.size == 2) {
                parts[0].lines().drop(1).forEach { line ->
                    when {
                        line.startsWith("title:") -> title = line.substringAfter(":").trim().trim('"')
                        line.startsWith("trigger:") -> trigger = line.substringAfter(":").trim().trim('"')
                        line.startsWith("pinned:") -> pinned = line.substringAfter(":").trim().equals("true", true)
                    }
                }
                body = parts[1].trimStart()
            }
        }
        return MdSnippet(title, trigger, pinned, expandTokens(body))
    }

    fun expandTokens(text: String): String {
        val now = LocalDateTime.now()
        return text
            .replace("\$today", LocalDate.now().toString())
            .replace("\$zk", now.format(zkFormatter))
    }

    suspend fun seedToGboardVault(
        context: Context,
        snippets: List<MdSnippet>,
        onlyPinned: Boolean = true,
        delayMs: Long = 260L
    ): Int = withContext(Dispatchers.Main) {
        val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        val targets = if (onlyPinned) snippets.filter { it.pinned }.ifEmpty { snippets } else snippets

        targets.forEach { snippet ->
            cm.setPrimaryClip(ClipData.newPlainText(snippet.title, snippet.body))
            delay(delayMs)
        }
        targets.size
    }
}
