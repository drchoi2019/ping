package com.chs.ping

import android.content.Context
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

/** The app ships with the game and replaces it with newer versions published on GitHub Pages. */
class Updater(private val context: Context) {
    private val downloads = File(context.filesDir, "web")

    private fun bundled() = JSONObject(context.assets.open("version.json").use { it.reader().readText() }).getLong("build")

    /** The newest downloaded version, or null if the one inside the app is newer. */
    fun newest(): File? = downloads.listFiles().orEmpty()
        .filter { (it.name.toLongOrNull() ?: 0) > bundled() }
        .maxByOrNull { it.name.toLong() }

    /** Downloads a newer version and returns its name, or null if there is none. Not for the main thread. */
    fun fetch(): String? {
        val list = get("version.json", System.currentTimeMillis())
        val new = JSONObject(String(list))
        val build = new.getLong("build")
        if (build <= (newest()?.name?.toLong() ?: bundled())) return null

        val work = File(downloads, "part")
        work.deleteRecursively()
        work.mkdirs()
        val files = new.getJSONObject("files")
        for (name in files.keys()) {
            if (!name.matches(Regex("[A-Za-z0-9_-]+\\.[a-z0-9]+"))) throw IOException("Bad name")
            val data = get(name, build)
            val hash = MessageDigest.getInstance("SHA-256").digest(data).joinToString("") { "%02x".format(it) }
            if (hash != files.getString(name)) throw IOException("Damaged file")
            File(work, name).writeBytes(data)
        }
        File(work, "version.json").writeBytes(list)
        val done = File(downloads, build.toString())
        done.deleteRecursively()
        if (!work.renameTo(done)) throw IOException("Could not save")
        return new.getString("version")
    }

    private fun get(name: String, mark: Long): ByteArray {
        val link = URL("https://drchoi2019.github.io/ping/$name?b=$mark").openConnection() as HttpURLConnection
        link.connectTimeout = 10_000
        link.readTimeout = 20_000
        link.useCaches = false
        try {
            if (link.responseCode != 200) throw IOException("HTTP ${link.responseCode}")
            return link.inputStream.use { it.readBytes() }
        } finally {
            link.disconnect()
        }
    }
}
