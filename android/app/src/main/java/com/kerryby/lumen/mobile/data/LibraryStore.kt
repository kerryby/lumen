package com.kerryby.lumen.mobile.data

import android.content.Context
import com.kerryby.lumen.mobile.net.Http
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString

@Serializable
data class LibraryState(
    val favorites: List<Track> = emptyList(),
    val history: List<Track> = emptyList(),
)

class LibraryStore(context: Context) {
    private val prefs = context.getSharedPreferences("lumen_library", Context.MODE_PRIVATE)
    private val _state = MutableStateFlow(load())
    val state: StateFlow<LibraryState> = _state.asStateFlow()

    fun isFavorite(key: String): Boolean = _state.value.favorites.any { it.key == key }

    fun toggleFavorite(track: Track): Boolean {
        val current = _state.value
        val exists = current.favorites.any { it.key == track.key }
        val favorites = if (exists) {
            current.favorites.filterNot { it.key == track.key }
        } else {
            listOf(track) + current.favorites
        }
        persist(current.copy(favorites = favorites))
        return !exists
    }

    fun addHistory(track: Track) {
        val current = _state.value
        val history = (listOf(track) + current.history.filterNot { it.key == track.key })
            .take(MAX_HISTORY)
        persist(current.copy(history = history))
    }

    fun clearHistory() {
        persist(_state.value.copy(history = emptyList()))
    }

    private fun persist(next: LibraryState) {
        _state.value = next
        prefs.edit().putString(KEY, Http.json.encodeToString(next)).apply()
    }

    private fun load(): LibraryState {
        val raw = prefs.getString(KEY, null) ?: return LibraryState()
        return runCatching { Http.json.decodeFromString<LibraryState>(raw) }
            .getOrDefault(LibraryState())
    }

    private companion object {
        const val KEY = "json"
        const val MAX_HISTORY = 100
    }
}
