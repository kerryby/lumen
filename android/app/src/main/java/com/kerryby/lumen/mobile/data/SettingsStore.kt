package com.kerryby.lumen.mobile.data

import android.content.Context
import com.kerryby.lumen.mobile.net.Http
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString

@Serializable
data class AppSettings(
    val soundcloudClientId: String = "",
    val yandexToken: String = "",
    val quality: String = "best",
    val theme: String = "dark",
)

class SettingsStore(context: Context) {
    private val prefs = context.getSharedPreferences("lumen_settings", Context.MODE_PRIVATE)
    private val _state = MutableStateFlow(load())
    val state: StateFlow<AppSettings> = _state.asStateFlow()

    fun save(next: AppSettings) {
        _state.value = next
        prefs.edit().putString(KEY, Http.json.encodeToString(next)).apply()
    }

    fun update(transform: (AppSettings) -> AppSettings) = save(transform(_state.value))

    private fun load(): AppSettings {
        val raw = prefs.getString(KEY, null) ?: return AppSettings()
        return runCatching { Http.json.decodeFromString<AppSettings>(raw) }
            .getOrDefault(AppSettings())
    }

    private companion object {
        const val KEY = "json"
    }
}
