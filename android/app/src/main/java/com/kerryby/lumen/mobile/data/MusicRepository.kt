package com.kerryby.lumen.mobile.data

import com.kerryby.lumen.mobile.net.ApiException
import com.kerryby.lumen.mobile.providers.SoundCloud
import com.kerryby.lumen.mobile.providers.Yandex
import com.kerryby.lumen.mobile.providers.YouTube
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.withTimeout

class MusicRepository(private val settings: SettingsStore) {

    suspend fun search(query: String, providers: List<Provider>, limit: Int): SearchOutcome =
        coroutineScope {
            val results = providers
                .map { provider ->
                    provider to async {
                        runCatching {
                            withTimeout(9000) { searchProvider(provider, query, limit) }
                        }
                    }
                }
                .map { (provider, deferred) -> provider to deferred.await() }

            SearchOutcome(
                groups = results.mapNotNull { (provider, result) ->
                    result.getOrNull()?.takeIf { it.isNotEmpty() }?.let {
                        SearchGroup(provider, it)
                    }
                },
                errors = results.mapNotNull { (provider, result) ->
                    result.exceptionOrNull()?.let {
                        provider to (it.message ?: "Ошибка сети")
                    }
                }.toMap(),
            )
        }

    suspend fun discover(limit: Int): List<Track> =
        SoundCloud.top(limit, settings.state.value.soundcloudClientId)

    suspend fun resolve(track: Track): PlaybackStream {
        val current = settings.state.value
        return when (track.provider) {
            Provider.SOUNDCLOUD ->
                SoundCloud.resolve(track, current.soundcloudClientId)
            Provider.YANDEX ->
                Yandex.resolve(track, current.yandexToken, current.quality)
            Provider.YOUTUBE ->
                throw ApiException(
                    "Звук из YouTube появится на следующем этапе. " +
                        "Сейчас играют SoundCloud и Яндекс.",
                )
        }
    }

    private suspend fun searchProvider(
        provider: Provider,
        query: String,
        limit: Int,
    ): List<Track> {
        val current = settings.state.value
        return when (provider) {
            Provider.YOUTUBE -> YouTube.search(query, limit)
            Provider.SOUNDCLOUD -> SoundCloud.search(query, limit, current.soundcloudClientId)
            Provider.YANDEX -> Yandex.search(query, limit, current.yandexToken)
        }
    }
}
