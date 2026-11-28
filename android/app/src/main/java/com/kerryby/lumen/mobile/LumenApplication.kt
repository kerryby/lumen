package com.kerryby.lumen.mobile

import android.app.Application
import coil.ImageLoader
import coil.ImageLoaderFactory
import com.kerryby.lumen.mobile.net.Http

class LumenApplication : Application(), ImageLoaderFactory {
    override fun onCreate() {
        super.onCreate()
        App.init(this)
    }

    // Обложки YouTube тоже идут через локальный туннель, поэтому Coil
    // использует тот же клиент, что и остальная сеть.
    override fun newImageLoader(): ImageLoader =
        ImageLoader.Builder(this)
            .okHttpClient { Http.client }
            .crossfade(true)
            .build()
}
