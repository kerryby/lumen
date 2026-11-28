package com.kerryby.lumen.mobile.data

import kotlinx.serialization.Serializable

@Serializable
enum class Provider(val id: String, val label: String) {
    YOUTUBE("youtube", "YouTube Music"),
    SOUNDCLOUD("soundcloud", "SoundCloud"),
    YANDEX("yandex", "Яндекс.Музыка");

    companion object {
        fun byId(id: String): Provider? = entries.firstOrNull { it.id == id }
    }
}

@Serializable
data class Track(
    val key: String,
    val provider: Provider,
    val id: String,
    val title: String,
    val artist: String,
    val album: String? = null,
    val durationMs: Long = 0L,
    val artworkUrl: String? = null,
    val sourceUrl: String? = null,
    val quality: String? = null,
)

data class PlaybackStream(
    val url: String,
    val hls: Boolean,
    val mimeType: String? = null,
    val quality: String? = null,
)

data class SearchGroup(val provider: Provider, val tracks: List<Track>)

data class SearchOutcome(
    val groups: List<SearchGroup> = emptyList(),
    val errors: Map<Provider, String> = emptyMap(),
) {
    val isEmpty: Boolean get() = groups.all { it.tracks.isEmpty() }
    val total: Int get() = groups.sumOf { it.tracks.size }
}
