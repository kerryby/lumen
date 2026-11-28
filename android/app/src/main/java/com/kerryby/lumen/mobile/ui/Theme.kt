package com.kerryby.lumen.mobile.ui

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.SideEffect
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalView
import androidx.core.view.WindowCompat
import android.app.Activity
import android.content.Context
import android.content.ContextWrapper

private val DarkScheme = darkColorScheme(
    primary = Color(0xFF8B9CFF),
    onPrimary = Color(0xFF0A0C12),
    primaryContainer = Color(0xFF272D44),
    onPrimaryContainer = Color(0xFFDDE1FF),
    secondary = Color(0xFF9BA6C8),
    onSecondary = Color(0xFF0A0C12),
    background = Color(0xFF0B0D12),
    onBackground = Color(0xFFE7E9F2),
    surface = Color(0xFF11141C),
    onSurface = Color(0xFFE7E9F2),
    surfaceVariant = Color(0xFF1A1E29),
    onSurfaceVariant = Color(0xFF9AA1B5),
    outline = Color(0xFF2A3040),
    outlineVariant = Color(0xFF20242F),
    error = Color(0xFFFF8A8A),
    onError = Color(0xFF2A0B0B),
    errorContainer = Color(0xFF3A1414),
    onErrorContainer = Color(0xFFFFD9D9),
)

private val LightScheme = lightColorScheme(
    primary = Color(0xFF4C5BD4),
    onPrimary = Color.White,
    primaryContainer = Color(0xFFDFE2FF),
    onPrimaryContainer = Color(0xFF11144A),
    background = Color(0xFFF6F7FB),
    onBackground = Color(0xFF14161E),
    surface = Color(0xFFFFFFFF),
    onSurface = Color(0xFF14161E),
    surfaceVariant = Color(0xFFEDEFF6),
    onSurfaceVariant = Color(0xFF5B6178),
    outline = Color(0xFFC9CDDB),
    error = Color(0xFFB3261E),
)

@Composable
fun LumenTheme(theme: String, content: @Composable () -> Unit) {
    val dark = when (theme) {
        "light" -> false
        "dark" -> true
        else -> isSystemInDarkTheme()
    }
    val view = LocalView.current
    if (!view.isInEditMode) {
        SideEffect {
            val activity = view.context.findActivity() ?: return@SideEffect
            val controller = WindowCompat.getInsetsController(activity.window, view)
            controller.isAppearanceLightStatusBars = !dark
            controller.isAppearanceLightNavigationBars = !dark
        }
    }
    MaterialTheme(
        colorScheme = if (dark) DarkScheme else LightScheme,
        content = content,
    )
}

private tailrec fun Context.findActivity(): Activity? = when (this) {
    is Activity -> this
    is ContextWrapper -> baseContext.findActivity()
    else -> null
}
