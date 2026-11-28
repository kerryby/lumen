package com.kerryby.lumen.mobile.providers

import com.kerryby.lumen.mobile.data.Provider
import com.kerryby.lumen.mobile.data.Track
import com.kerryby.lumen.mobile.net.Http
import com.kerryby.lumen.mobile.net.TunnelProxy
import com.kerryby.lumen.mobile.net.array
import com.kerryby.lumen.mobile.net.int
import com.kerryby.lumen.mobile.net.obj
import com.kerryby.lumen.mobile.net.string
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonObject

object YouTube {
    private const val KEY = "AIzaSyAO_FJ2SlqU8Q4STEHLGCilw_Y9_11qcW8"
    private const val CLIENT_VERSION = "2.20241126.01.00"

    suspend fun search(query: String, limit: Int): List<Track> {
        // Ждём локальный туннель: без него YouTube в этой сети недоступен.
        TunnelProxy.awaitPort()
        val body = buildJsonObject {
            putJsonObject("context") {
                putJsonObject("client") {
                    put("clientName", "WEB")
                    put("clientVersion", CLIENT_VERSION)
                    put("hl", "en")
                    put("gl", "US")
                }
            }
            put("query", query)
        }.toString()

        val payload = Http.postJson(
            "https://www.youtube.com/youtubei/v1/search?key=$KEY&prettyPrint=false",
            body,
            mapOf(
                "Accept-Language" to "en-US,en;q=0.9",
                "Origin" to "https://www.youtube.com",
                "Referer" to "https://www.youtube.com/",
                "X-YouTube-Client-Name" to "1",
                "X-YouTube-Client-Version" to CLIENT_VERSION,
            ),
        )

        val renderers = mutableListOf<JsonObject>()
        collect(payload, renderers, maxOf(limit * 3, 12))

        val tracks = mutableListOf<Track>()
        for (renderer in renderers) {
            val videoId = renderer.string("videoId") ?: continue
            val durationMs = readDuration(readText(renderer["lengthText"]))
            // Нулевая длительность — прямой эфир или премьера: звука там нет.
            if (durationMs <= 0) continue
            val rawTitle = readText(renderer["title"])
            val channel = readText(renderer["ownerText"])
                .ifEmpty { readText(renderer["longBylineText"]) }
            tracks.add(normalizeEntry(videoId, rawTitle, channel, durationMs, thumbnail(renderer)))
            if (tracks.size >= limit) break
        }
        return tracks
    }

    private fun collect(node: JsonElement, out: MutableList<JsonObject>, limit: Int) {
        if (out.size >= limit) return
        when (node) {
            is JsonObject -> {
                val renderer = node["videoRenderer"] as? JsonObject
                if (renderer != null) {
                    out.add(renderer)
                    if (out.size >= limit) return
                }
                for (value in node.values) collect(value, out, limit)
            }
            is JsonArray -> for (item in node) collect(item, out, limit)
            else -> Unit
        }
    }

    private fun readText(element: JsonElement?): String {
        val obj = element as? JsonObject ?: return ""
        obj.string("simpleText")?.let { return it }
        val runs = obj.array("runs") ?: return ""
        return runs.joinToString("") { (it as? JsonObject)?.string("text").orEmpty() }
    }

    private fun readDuration(value: String): Long {
        if (value.isBlank()) return 0
        val parts = value.split(':').map { it.trim().toIntOrNull() ?: return 0 }
        if (parts.isEmpty()) return 0
        var seconds = 0L
        for (part in parts) seconds = seconds * 60 + part
        return seconds * 1000
    }

    private fun thumbnail(renderer: JsonObject): String? {
        val list = renderer.obj("thumbnail")?.array("thumbnails") ?: return null
        return list
            .mapNotNull { it as? JsonObject }
            .maxByOrNull { (it.int("width") ?: 0) * (it.int("height") ?: 0) }
            ?.string("url")
    }

    private fun normalizeEntry(
        videoId: String,
        rawTitle: String,
        channel: String,
        durationMs: Long,
        artwork: String?,
    ): Track {
        var artist = cleanChannel(channel).ifEmpty { "YouTube Music" }
        var title = cleanTitle(rawTitle).ifEmpty { rawTitle }

        val match = Regex("^(.+?)\\s+-\\s+(.+)$").find(title)
        if (match != null) {
            val first = match.groupValues[1].trim()
            val rest = match.groupValues[2].trim()
            val generic = Regex(
                "^(youtube|youtube music|various artists|music)$",
                RegexOption.IGNORE_CASE,
            ).matches(artist)
            if (generic || normalizeText(first).contains(normalizeText(artist))) {
                if (first.isNotEmpty()) artist = first
                if (rest.isNotEmpty()) title = rest
            }
        }

        return Track(
            key = "youtube:$videoId",
            provider = Provider.YOUTUBE,
            id = videoId,
            title = title,
            artist = artist,
            durationMs = durationMs,
            artworkUrl = artwork ?: "https://i.ytimg.com/vi/$videoId/hqdefault.jpg",
            sourceUrl = "https://www.youtube.com/watch?v=$videoId",
            quality = "YouTube · Opus",
        )
    }

    private fun cleanChannel(channel: String): String =
        channel
            .replace(Regex("\\s*-\\s*topic$", RegexOption.IGNORE_CASE), "")
            .replace(Regex("\\s*vevo$", RegexOption.IGNORE_CASE), "")
            .replace(Regex("\\s*official$", RegexOption.IGNORE_CASE), "")
            .trim()

    private fun cleanTitle(raw: String): String =
        raw
            .replace(
                Regex(
                    "\\s*[\\[(](?:official\\s*)?(?:music\\s*)?(?:video|audio|lyrics?|visuali[sz]er|hd|hq|4k|remaster(?:ed)?|explicit)[^\\])]*[\\])]",
                    RegexOption.IGNORE_CASE,
                ),
                "",
            )
            .replace(Regex("\\s*\\|\\s*(?:official|lyrics?|audio|video).*$", RegexOption.IGNORE_CASE), "")
            .replace(Regex("\\s{2,}"), " ")
            .trim()

    private fun normalizeText(value: String): String =
        value.lowercase().replace(Regex("[^\\p{L}\\p{N}]+"), " ").trim()
}
