package com.kerryby.lumen.mobile.providers

import com.kerryby.lumen.mobile.data.PlaybackStream
import com.kerryby.lumen.mobile.data.Provider
import com.kerryby.lumen.mobile.data.Track
import com.kerryby.lumen.mobile.net.ApiException
import com.kerryby.lumen.mobile.net.Http
import com.kerryby.lumen.mobile.net.array
import com.kerryby.lumen.mobile.net.bool
import com.kerryby.lumen.mobile.net.int
import com.kerryby.lumen.mobile.net.long
import com.kerryby.lumen.mobile.net.obj
import com.kerryby.lumen.mobile.net.string
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import okhttp3.HttpUrl.Companion.toHttpUrl

object Yandex {
    private const val BASE = "https://api.music.yandex.net"

    suspend fun search(query: String, limit: Int, token: String?): List<Track> {
        val url = "$BASE/search".toHttpUrl().newBuilder()
            .addQueryParameter("text", query)
            .addQueryParameter("type", "track")
            .addQueryParameter("page", "0")
            .addQueryParameter("nocorrect", "false")
            .build()
        val payload = request(url.toString(), token)
        val tracks = payload.obj("result")?.obj("tracks")?.array("results")
            ?: JsonArray(emptyList())
        return tracks.mapNotNull { (it as? JsonObject)?.let(::normalize) }.take(limit)
    }

    suspend fun resolve(track: Track, token: String?, quality: String): PlaybackStream {
        val access = token?.trim().orEmpty()
        if (access.isEmpty()) {
            throw ApiException(
                "Полный трек Яндекс.Музыки требует OAuth-токен. Добавьте его в настройках.",
            )
        }

        val attempts: List<String?> = when (quality) {
            "normal" -> listOf(null)
            "high" -> listOf(null)
            else -> listOf("lossless", null)
        }

        var lastError = "Яндекс.Музыка не отдала поток"
        for (attempt in attempts) {
            try {
                val url = "$BASE/tracks/${track.id}/download-info".toHttpUrl().newBuilder().apply {
                    if (attempt != null) addQueryParameter("quality", attempt)
                }.build()
                val payload = request(url.toString(), access)
                val items = payload.array("result") ?: JsonArray(emptyList())
                val chosen = items
                    .mapNotNull { it as? JsonObject }
                    .filter { it.bool("preview") != true }
                    .maxByOrNull { item ->
                        val bitrate = item.int("bitrateInKbps") ?: 0
                        if (item.string("codec") == "flac") 1000 + bitrate else bitrate
                    } ?: continue
                val infoUrl = chosen.string("downloadInfoUrl") ?: continue
                val xml = Http.text(infoUrl)
                val host = Regex("<host>([^<]+)</host>").find(xml)?.groupValues?.get(1)?.trim()
                val path = Regex("<path>([^<]+)</path>").find(xml)?.groupValues?.get(1)?.trim()
                if (host.isNullOrEmpty() || path.isNullOrEmpty()) continue
                val codec = chosen.string("codec") ?: "mp3"
                val bitrate = chosen.int("bitrateInKbps")
                return PlaybackStream(
                    url = "https://$host$path",
                    hls = false,
                    mimeType = when (codec) {
                        "flac" -> "audio/flac"
                        "aac", "he-aac" -> "audio/aac"
                        else -> "audio/mpeg"
                    },
                    quality = (codec.uppercase() + (bitrate?.let { " $it" } ?: "")).trim(),
                )
            } catch (error: Exception) {
                lastError = error.message ?: lastError
            }
        }
        throw ApiException(lastError)
    }

    private suspend fun request(url: String, token: String?): JsonObject {
        val headers = mutableMapOf(
            "X-Yandex-Music-Client" to "YandexMusicDesktop/5.36.0",
            "Accept-Language" to "ru-RU,ru;q=0.9,en;q=0.8",
        )
        if (!token.isNullOrBlank()) {
            headers["Authorization"] = "OAuth ${token.trim()}"
        }
        return try {
            Http.json(url, headers) as? JsonObject
                ?: throw ApiException("Яндекс.Музыка вернула неожиданный ответ")
        } catch (error: ApiException) {
            val message = error.message.orEmpty()
            when {
                message.contains("401") ->
                    throw ApiException("Токен Яндекс.Музыки недействителен")
                message.contains("403") ->
                    throw ApiException("Яндекс.Музыка отклонила запрос")
                else -> throw error
            }
        }
    }

    private fun normalize(item: JsonObject): Track? {
        val id = item.long("id") ?: return null
        val title = item.string("title") ?: return null
        val artists = item.array("artists")
            ?.mapNotNull { (it as? JsonObject)?.string("name")?.trim() }
            ?.filter { it.isNotEmpty() }
            .orEmpty()
        val album = item.array("albums")?.firstOrNull() as? JsonObject
        val cover = item.string("coverUri") ?: album?.string("coverUri")
        return Track(
            key = "yandex:$id",
            provider = Provider.YANDEX,
            id = id.toString(),
            title = title,
            artist = artists.joinToString(", ").ifEmpty { "Яндекс.Музыка" },
            album = album?.string("title"),
            durationMs = item.long("durationMs") ?: 0L,
            artworkUrl = coverUrl(cover),
            sourceUrl = "https://music.yandex.ru/track/$id",
            quality = "MP3 / FLAC",
        )
    }

    private fun coverUrl(uri: String?): String? {
        if (uri.isNullOrBlank()) return null
        val sized = uri.replace("%%", "600x600")
        return if (sized.startsWith("http")) sized else "https://$sized"
    }
}
