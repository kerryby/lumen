package com.kerryby.lumen.mobile.playback

import android.content.Context
import androidx.annotation.OptIn
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.session.MediaSession
import com.kerryby.lumen.mobile.data.LibraryStore
import com.kerryby.lumen.mobile.data.MusicRepository
import com.kerryby.lumen.mobile.data.Track
import com.kerryby.lumen.mobile.net.Http
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlin.random.Random

enum class RepeatMode { OFF, ALL, ONE }

data class PlayerUiState(
    val track: Track? = null,
    val isPlaying: Boolean = false,
    val buffering: Boolean = false,
    val positionMs: Long = 0L,
    val durationMs: Long = 0L,
    val shuffle: Boolean = false,
    val repeat: RepeatMode = RepeatMode.OFF,
    val favorite: Boolean = false,
    val error: String? = null,
    val queueSize: Int = 0,
    val queueIndex: Int = 0,
)

@OptIn(UnstableApi::class)
class PlayerController(
    context: Context,
    private val repository: MusicRepository,
    private val library: LibraryStore,
) {
    private val appContext = context.applicationContext

    // Тот же User-Agent, что и у остальных запросов: CDN SoundCloud
    // и хранилище Яндекса спокойнее относятся к «браузерному» клиенту.
    private val dataSourceFactory = DefaultHttpDataSource.Factory()
        .setUserAgent(Http.USER_AGENT)
        .setAllowCrossProtocolRedirects(true)

    val player: ExoPlayer = ExoPlayer.Builder(appContext)
        .setMediaSourceFactory(DefaultMediaSourceFactory(dataSourceFactory))
        .setAudioAttributes(
            AudioAttributes.Builder()
                .setUsage(C.USAGE_MEDIA)
                .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
                .build(),
            true,
        )
        .setHandleAudioBecomingNoisy(true)
        // Без этого звук обрывается, когда гаснет экран: система усыпляет
        // процесс. WAKE_MODE_NETWORK держит частичный wakelock на время игры.
        .setWakeMode(C.WAKE_MODE_NETWORK)
        .build()

    // Держим ссылку: сессия живёт всё время работы приложения и даёт
    // управление с экрана блокировки и из системного медиаплеера.
    @Suppress("unused")
    private val session: MediaSession = MediaSession.Builder(appContext, player).build()

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

    private val _state = MutableStateFlow(PlayerUiState())
    val state: StateFlow<PlayerUiState> = _state.asStateFlow()

    private var queue: List<Track> = emptyList()
    private var index = -1
    private var loadJob: Job? = null
    private var shuffle = false
    private var repeat = RepeatMode.OFF

    init {
        player.addListener(object : Player.Listener {
            override fun onIsPlayingChanged(isPlaying: Boolean) = sync()

            override fun onPlaybackStateChanged(playbackState: Int) {
                if (playbackState == Player.STATE_ENDED) {
                    next(auto = true)
                }
                sync()
            }

            override fun onPlayerError(error: PlaybackException) {
                _state.update {
                    it.copy(
                        buffering = false,
                        isPlaying = false,
                        error = describe(error),
                    )
                }
            }
        })

        scope.launch {
            while (isActive) {
                val playbackState = player.playbackState
                if (playbackState == Player.STATE_READY ||
                    playbackState == Player.STATE_BUFFERING
                ) {
                    _state.update {
                        it.copy(
                            positionMs = player.currentPosition.coerceAtLeast(0L),
                            durationMs = player.duration.takeIf { value -> value > 0 }
                                ?: it.durationMs,
                        )
                    }
                }
                delay(500)
            }
        }

        scope.launch {
            library.state.collect { lib ->
                _state.update { current ->
                    val track = current.track ?: return@update current
                    current.copy(favorite = lib.favorites.any { it.key == track.key })
                }
            }
        }
    }

    fun play(tracks: List<Track>, startIndex: Int) {
        if (tracks.isEmpty()) return
        queue = tracks
        index = startIndex.coerceIn(0, tracks.lastIndex)
        load(queue[index])
    }

    fun toggle() {
        val track = queue.getOrNull(index) ?: return
        val state = player.playbackState
        if (player.mediaItemCount == 0 || state == Player.STATE_IDLE || state == Player.STATE_ENDED) {
            load(track)
            return
        }
        if (player.isPlaying) player.pause() else player.play()
    }

    fun next(auto: Boolean = false) {
        if (queue.isEmpty()) return
        val target = nextIndex(auto)
        if (target == null) {
            player.pause()
            return
        }
        index = target
        load(queue[target])
    }

    fun previous() {
        if (queue.isEmpty()) return
        if (player.currentPosition > 4000L) {
            player.seekTo(0)
            return
        }
        val target = when {
            shuffle && queue.size > 1 -> randomIndex()
            index - 1 >= 0 -> index - 1
            else -> queue.lastIndex
        }
        index = target
        load(queue[target])
    }

    fun seekTo(positionMs: Long) {
        if (player.mediaItemCount == 0) return
        player.seekTo(positionMs.coerceAtLeast(0L))
        _state.update { it.copy(positionMs = positionMs.coerceAtLeast(0L)) }
    }

    fun toggleShuffle() {
        shuffle = !shuffle
        _state.update { it.copy(shuffle = shuffle) }
    }

    fun cycleRepeat() {
        repeat = when (repeat) {
            RepeatMode.OFF -> RepeatMode.ALL
            RepeatMode.ALL -> RepeatMode.ONE
            RepeatMode.ONE -> RepeatMode.OFF
        }
        _state.update { it.copy(repeat = repeat) }
    }

    fun toggleFavorite() {
        val track = _state.value.track ?: return
        val favorite = library.toggleFavorite(track)
        _state.update { it.copy(favorite = favorite) }
    }

    fun dismissError() {
        _state.update { it.copy(error = null) }
    }

    private fun load(track: Track) {
        loadJob?.cancel()
        runCatching { player.stop() }
        _state.update {
            it.copy(
                track = track,
                buffering = true,
                isPlaying = false,
                error = null,
                positionMs = 0L,
                durationMs = track.durationMs,
                favorite = library.isFavorite(track.key),
                queueSize = queue.size,
                queueIndex = index,
            )
        }

        loadJob = scope.launch {
            try {
                val stream = repository.resolve(track)
                val metadata = MediaMetadata.Builder()
                    .setTitle(track.title)
                    .setArtist(track.artist)
                    .setAlbumTitle(track.album)
                    .setArtworkUri(track.artworkUrl?.let { android.net.Uri.parse(it) })
                    .build()
                val item = MediaItem.Builder()
                    .setUri(stream.url)
                    .setMediaMetadata(metadata)
                    .apply {
                        if (stream.hls) setMimeType(MimeTypes.APPLICATION_M3U8)
                    }
                    .build()
                player.setMediaItem(item)
                player.prepare()
                player.play()
                library.addHistory(track)
            } catch (error: CancellationException) {
                throw error
            } catch (error: Exception) {
                _state.update {
                    it.copy(
                        buffering = false,
                        isPlaying = false,
                        error = error.message ?: "Не удалось воспроизвести трек",
                    )
                }
            }
        }
    }

    private fun nextIndex(auto: Boolean): Int? {
        if (queue.isEmpty()) return null
        if (repeat == RepeatMode.ONE && auto) return index
        if (shuffle && queue.size > 1) return randomIndex()
        if (index + 1 < queue.size) return index + 1
        return if (repeat == RepeatMode.ALL || !auto) 0 else null
    }

    private fun randomIndex(): Int {
        if (queue.size <= 1) return 0
        var candidate = index
        while (candidate == index) candidate = Random.nextInt(queue.size)
        return candidate
    }

    private fun sync() {
        _state.update {
            it.copy(
                isPlaying = player.isPlaying,
                buffering = player.playbackState == Player.STATE_BUFFERING,
                durationMs = player.duration.takeIf { value -> value > 0 } ?: it.durationMs,
                positionMs = player.currentPosition.coerceAtLeast(0L),
            )
        }
    }

    private fun describe(error: PlaybackException): String = when (error.errorCode) {
        PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED,
        PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT,
        -> "Нет соединения с сервером потока"
        PlaybackException.ERROR_CODE_IO_BAD_HTTP_STATUS -> "Сервис отклонил запрос потока"
        PlaybackException.ERROR_CODE_DECODING_FAILED -> "Не удалось декодировать звук"
        else -> error.message ?: "Ошибка воспроизведения"
    }
}
