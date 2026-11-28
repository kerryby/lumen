package com.kerryby.lumen.mobile

import android.content.Context
import com.kerryby.lumen.mobile.data.LibraryStore
import com.kerryby.lumen.mobile.data.MusicRepository
import com.kerryby.lumen.mobile.data.SettingsStore
import com.kerryby.lumen.mobile.net.TunnelProxy
import com.kerryby.lumen.mobile.playback.PlayerController

/**
 * Простой сервис-локатор: приложение маленькое, DI-фреймворк здесь не нужен.
 */
object App {
    lateinit var settings: SettingsStore
        private set
    lateinit var library: LibraryStore
        private set
    lateinit var repository: MusicRepository
        private set
    lateinit var player: PlayerController
        private set

    private var initialized = false

    fun init(context: Context) {
        if (initialized) return
        initialized = true
        val appContext = context.applicationContext
        TunnelProxy.start()
        settings = SettingsStore(appContext)
        library = LibraryStore(appContext)
        repository = MusicRepository(settings)
        player = PlayerController(appContext, repository, library)
    }
}
