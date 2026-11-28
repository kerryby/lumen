package com.kerryby.lumen.mobile.providers

import com.kerryby.lumen.mobile.data.PlaybackStream
import com.kerryby.lumen.mobile.data.Provider
import com.kerryby.lumen.mobile.data.Track
import com.kerryby.lumen.mobile.net.ApiException
import com.kerryby.lumen.mobile.net.Http
import com.kerryby.lumen.mobile.net.array
import com.kerryby.lumen.mobile.net.bool
import com.kerryby.lumen.mobile.net.long
import com.kerryby.lumen.mobile.net.obj
import com.kerryby.lumen.mobile.net.string
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import okhttp3.HttpUrl.Companion.toHttpUrl

object SoundCloud {
    private const val BASE = "https://api-v2.soundcloud.com"

    // Резервные публичные Client ID: главная страница SoundCloud доступна
    // не из всех сетей, а нерабочие ID отсеиваются проверочным запросом.
    private val FALLBACK_IDS = listOf(
        "KKzJxmw11tYpCs6T24P4uUYhqmjalG6M",
        "a3e059563d7fd3372b49b37f00a00bcf",
        "iZIs9mchVcX5lhVRyQGGAYlNPVldzAoX",
        "2t9loNQH90kzJcsFCODdigxfp325aq4KE",
        "p5F8sIiHU4qTS8jxhLwLL5pG7GXKk4hH",
    )

    private val mutex = Mutex()

    @Volatile
    private var cachedId: String? = null

    @Volatile
    private var cachedUntil: Long = 0L

    suspend fun search(query: String, limit: Int, manualClientId: String?): List<Track> {
        val payload = api(
            "/search/tracks",
            mapOf(
                "q" to query,
                "limit" to limit.toString(),
                "offset" to "0",
                "linked_partitioning" to "1",
            ),
            manualClientId,
        )
        val items = payload.array("collection") ?: JsonArray(emptyList())
        return items.mapNotNull { (it as? JsonObject)?.let(::normalize) }
    }

    suspend fun top(limit: Int, manualClientId: String?): List<Track> {
        val payload = api(
            "/charts",
            mapOf(
                "kind" to "top",
                "genre" to "soundcloud:genres:all-music",
                "limit" to limit.toString(),
            ),
            manualClientId,
        )
        val items = payload.array("collection") ?: return emptyList()
        return items.mapNotNull { item ->
            (item as? JsonObject)?.obj("track")?.let(::normalize)
        }
    }

    suspend fun resolve(track: Track, manualClientId: String?): PlaybackStream {
        val payload = api("/tracks/${track.id}", emptyMap(), manualClientId)
        if (payload.bool("streamable") == false) {
            throw ApiException("SoundCloud не разрешает воспроизведение этого трека целиком")
        }
        val policy = payload.string("policy")
        if (policy == "BLOCK" || policy == "SNIP") {
            throw ApiException("SoundCloud не разрешает воспроизведение этого трека целиком")
        }
        val transcodings = payload.obj("media")?.array("transcodings")
            ?: JsonArray(emptyList())
        if (transcodings.isEmpty()) {
            throw ApiException("SoundCloud не вернул варианты потока")
        }

        val ordered = transcodings
            .mapNotNull { it as? JsonObject }
            .sortedByDescending { rank(it.string("preset")) }

        var lastError: String? = null
        for (transcoding in ordered) {
            try {
                val rawUrl = transcoding.string("url") ?: continue
                val builder = rawUrl.toHttpUrl().newBuilder()
                builder.addQueryParameter("client_id", clientId(manualClientId))
                payload.string("track_authorization")?.let {
                    builder.addQueryParameter("track_authorization", it)
                }
                val stream = Http.json(
                    builder.build().toString(),
                    mapOf("Accept" to "application/json; charset=utf-8"),
                ) as? JsonObject ?: continue
                val streamUrl = stream.string("url") ?: continue
                val format = transcoding.obj("format")
                val protocol = format?.string("protocol")
                val hls = protocol == "hls" ||
                    Regex("\\.m3u8(?:[?#]|$)").containsMatchIn(streamUrl)
                return PlaybackStream(
                    url = streamUrl,
                    hls = hls,
                    mimeType = format?.string("mime_type")
                        ?: if (hls) "application/vnd.apple.mpegurl" else "audio/mpeg",
                    quality = transcoding.string("preset") ?: transcoding.string("quality"),
                )
            } catch (error: Exception) {
                lastError = error.message
            }
        }
        throw ApiException("SoundCloud не отдал поток" + (lastError?.let { ": $it" } ?: ""))
    }

    private fun rank(preset: String?): Int {
        val value = preset.orEmpty()
        return when {
            value.contains("hq") || value.contains("256") -> 3
            value.contains("sq") || value.contains("160") -> 2
            else -> 1
        }
    }

    private fun normalize(item: JsonObject): Track? {
        val id = item.long("id") ?: return null
        val title = item.string("title") ?: return null
        if (item.bool("streamable") == false) return null
        val policy = item.string("policy")
        if (policy == "BLOCK" || policy == "SNIP") return null

        val publisher = item.obj("publisher_metadata")
        val user = item.obj("user")
        val artist = publisher?.string("artist")?.trim()?.takeIf { it.isNotEmpty() }
            ?: user?.string("username")?.trim()?.takeIf { it.isNotEmpty() }
            ?: "SoundCloud"
        val artwork = item.string("artwork_url") ?: user?.string("avatar_url")
        val preset = item.obj("media")?.array("transcodings")
            ?.mapNotNull { (it as? JsonObject)?.string("preset") }
            ?.firstOrNull()

        return Track(
            key = "soundcloud:$id",
            provider = Provider.SOUNDCLOUD,
            id = id.toString(),
            title = title,
            artist = artist,
            album = publisher?.string("album_title"),
            durationMs = item.long("full_duration") ?: item.long("duration") ?: 0L,
            artworkUrl = artwork?.let(::upgradeArtwork),
            sourceUrl = item.string("permalink_url"),
            quality = preset?.let { label ->
                val bitrate = Regex("(\\d+)").find(label)?.groupValues?.get(1)
                if (bitrate != null) "AAC $bitrate кбит/с" else "AAC"
            },
        )
    }

    private fun upgradeArtwork(url: String): String =
        url.replace("-large.", "-t500x500.").replace("-crop.", "-t500x500.")

    private suspend fun api(
        path: String,
        params: Map<String, String>,
        manualClientId: String?,
    ): JsonObject {
        var lastError: Exception? = null
        repeat(2) {
            val id = clientId(manualClientId)
            val url = (BASE + path).toHttpUrl().newBuilder().apply {
                params.forEach { (name, value) -> addQueryParameter(name, value) }
                addQueryParameter("client_id", id)
            }.build()
            try {
                return Http.json(
                    url.toString(),
                    mapOf("Accept" to "application/json; charset=utf-8"),
                ) as? JsonObject ?: throw ApiException("SoundCloud вернул неожиданный ответ")
            } catch (error: Exception) {
                lastError = error
                if (!manualClientId.isNullOrBlank()) throw error
                cachedId = null
            }
        }
        throw lastError ?: ApiException("SoundCloud недоступен")
    }

    private suspend fun clientId(manualClientId: String?): String {
        if (!manualClientId.isNullOrBlank()) return manualClientId.trim()
        cachedId?.let { if (cachedUntil > System.currentTimeMillis()) return it }
        return mutex.withLock {
            cachedId?.let { if (cachedUntil > System.currentTimeMillis()) return@withLock it }

            // Сначала проверяем известные Client ID: это один короткий запрос
            // вместо загрузки главной страницы и десятка JS-бандлов.
            for (candidate in FALLBACK_IDS) {
                if (isValidClientId(candidate)) {
                    cachedId = candidate
                    cachedUntil = System.currentTimeMillis() + 12 * 60 * 60 * 1000
                    return@withLock candidate
                }
            }

            val candidates = linkedSetOf<String>()

            runCatching {
                val html = Http.text(
                    "https://soundcloud.com/",
                    mapOf("Accept-Language" to "en-US,en;q=0.9"),
                )
                val assets = Regex(
                    """src="(https://a-v2\.sndcdn\.com/assets/[^"]+\.js)"""",
                ).findAll(html).map { it.groupValues[1] }.take(12).toList()

                coroutineScope {
                    val found = assets.map { asset ->
                        async {
                            runCatching {
                                val script = Http.text(asset)
                                Regex(
                                    """client_id\s*[:=]\s*["']([A-Za-z0-9]{20,})["']""",
                                ).find(script)?.groupValues?.get(1)
                            }.getOrNull()
                        }
                    }
                    found.forEach { value -> value.await()?.let(candidates::add) }
                }
            }

            for (candidate in candidates) {
                if (isValidClientId(candidate)) {
                    cachedId = candidate
                    cachedUntil = System.currentTimeMillis() + 12 * 60 * 60 * 1000
                    return@withLock candidate
                }
            }
            throw ApiException("Не удалось определить Client ID SoundCloud")
        }
    }

    private suspend fun isValidClientId(clientId: String): Boolean = runCatching {
        val url = "$BASE/search/tracks".toHttpUrl().newBuilder()
            .addQueryParameter("q", "test")
            .addQueryParameter("limit", "1")
            .addQueryParameter("client_id", clientId)
            .build()
        Http.text(url.toString(), mapOf("Accept" to "application/json; charset=utf-8"))
        true
    }.getOrDefault(false)
}
