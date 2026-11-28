package probe

import com.kerryby.lumen.mobile.net.Http
import com.kerryby.lumen.mobile.net.TunnelProxy
import com.kerryby.lumen.mobile.providers.SoundCloud
import com.kerryby.lumen.mobile.providers.Yandex
import com.kerryby.lumen.mobile.providers.YouTube
import kotlinx.coroutines.runBlocking
import okhttp3.Request
import java.net.URI

private fun fetch(url: String, range: String? = null): Triple<Int, String?, ByteArray> {
    val builder = Request.Builder().url(url)
    if (range != null) builder.header("Range", range)
    Http.client.newCall(builder.build()).execute().use { response ->
        val bytes = response.body?.bytes() ?: ByteArray(0)
        return Triple(response.code, response.header("Content-Type"), bytes)
    }
}

private fun probeHls(url: String) {
    var current = url
    repeat(3) { level ->
        if (!current.contains(".m3u8")) {
            val (code, type, bytes) = fetch(current, "bytes=0-131071")
            println("    segment $code $type ${bytes.size}b")
            return
        }
        val (code, type, bytes) = fetch(current)
        println("    hls[$level] $code $type ${bytes.size}b")
        val text = bytes.toString(Charsets.UTF_8)
        val next = text.lineSequence()
            .map { it.trim() }
            .firstOrNull { it.isNotEmpty() && !it.startsWith("#") }
            ?: return
        current = URI(current).resolve(next).toString()
    }
}

fun main() = runBlocking {
    TunnelProxy.start()
    println("tunnel port: ${TunnelProxy.awaitPort(5000)}")

    val soundcloud = runCatching { SoundCloud.search("adele hello", 3, null) }
    soundcloud.onSuccess { list ->
        println("soundcloud search: ${list.size}")
        list.forEach { println("  ${it.artist} — ${it.title} [${it.quality}]") }
    }.onFailure { println("soundcloud search error: ${it.message}") }

    soundcloud.getOrNull()?.firstOrNull()?.let { track ->
        val started = System.currentTimeMillis()
        val stream = runCatching { SoundCloud.resolve(track, null) }
        println(
            "soundcloud resolve: " +
                (stream.getOrNull()?.let { "hls=${it.hls} quality=${it.quality}" }
                    ?: stream.exceptionOrNull()?.message) +
                " (${System.currentTimeMillis() - started} ms)",
        )
        stream.getOrNull()?.let { source ->
            if (source.hls) {
                probeHls(source.url)
            } else {
                val media = fetch(source.url, "bytes=0-131071")
                println("  media: ${media.first} ${media.second} ${media.third.size}b")
            }
        }
    }

    val yandex = runCatching { Yandex.search("adele hello", 3, null) }
    yandex.onSuccess { list ->
        println("yandex search: ${list.size}")
        list.forEach { println("  ${it.artist} — ${it.title}") }
    }.onFailure { println("yandex search error: ${it.message}") }
    yandex.getOrNull()?.firstOrNull()?.let { track ->
        val resolved = runCatching { Yandex.resolve(track, null, "best") }
        println("yandex resolve without token: ${resolved.exceptionOrNull()?.message ?: "unexpected success"}")
    }

    val youtube = runCatching { YouTube.search("adele hello", 3) }
    youtube.onSuccess { list ->
        println("youtube search: ${list.size}")
        list.forEach { println("  ${it.artist} — ${it.title} (${it.durationMs} ms)") }
    }.onFailure { println("youtube search error: ${it.message}") }

    println("probe finished")
}
