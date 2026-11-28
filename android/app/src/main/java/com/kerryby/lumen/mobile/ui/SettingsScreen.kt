package com.kerryby.lumen.mobile.ui

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.kerryby.lumen.mobile.App

@Composable
fun SettingsScreen() {
    val toast = rememberToaster()
    val context = LocalContext.current
    val settings by App.settings.state.collectAsState()
    var clientId by remember(settings.soundcloudClientId) {
        mutableStateOf(settings.soundcloudClientId)
    }
    var token by remember(settings.yandexToken) {
        mutableStateOf(settings.yandexToken)
    }

    LazyColumn(
        Modifier.fillMaxSize(),
        contentPadding = PaddingValues(18.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        item {
            Text(
                "Настройки",
                style = MaterialTheme.typography.headlineMedium,
                fontWeight = FontWeight.Bold,
            )
            Text(
                "Доступы, качество и оформление",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }

        item {
            SettingsCard(
                "SoundCloud",
                "Client ID нужен, только если автоматический поиск перестал работать. " +
                    "Обычно поле можно оставить пустым.",
            ) {
                OutlinedTextField(
                    value = clientId,
                    onValueChange = { clientId = it },
                    label = { Text("Client ID") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                Spacer(Modifier.height(10.dp))
                Button(
                    onClick = {
                        App.settings.update { it.copy(soundcloudClientId = clientId.trim()) }
                        toast("Client ID сохранён")
                    },
                ) {
                    Text("Сохранить")
                }
            }
        }

        item {
            SettingsCard(
                "Яндекс.Музыка",
                "Без токена поиск работает, но Яндекс отдаёт только 30-секундное превью. " +
                    "Токен добавляет полные треки и качество до FLAC.",
            ) {
                OutlinedTextField(
                    value = token,
                    onValueChange = { token = it },
                    label = { Text("OAuth-токен") },
                    placeholder = { Text("y0_Ag… или ссылка после входа") },
                    minLines = 2,
                    maxLines = 4,
                    modifier = Modifier.fillMaxWidth(),
                )
                Spacer(Modifier.height(10.dp))
                Row(
                    verticalAlignment = androidx.compose.ui.Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Button(
                        onClick = {
                            App.settings.update {
                                it.copy(yandexToken = extractAccessToken(token))
                            }
                            toast("Токен сохранён")
                        },
                    ) {
                        Text("Сохранить")
                    }
                    TextButton(
                        onClick = {
                            val url = "https://oauth.yandex.ru/authorize?response_type=token" +
                                "&client_id=23cabbbdc6cd418abb4b6d7a0f4b1b1a"
                            runCatching {
                                context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
                            }.onFailure { toast("Не удалось открыть браузер") }
                        },
                    ) {
                        Text("Получить токен")
                    }
                }
                Spacer(Modifier.height(6.dp))
                Text(
                    "После входа Яндекс покажет access_token=… в адресной строке. " +
                        "Можно вставить ссылку целиком — Lumen достанет токен сам.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }

        item {
            SettingsCard(
                "Качество",
                "Влияет на выбор потока Яндекс.Музыки. SoundCloud отдаёт лучший доступный вариант.",
            ) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    ChoiceChip("Лучшее", settings.quality == "best") {
                        App.settings.update { it.copy(quality = "best") }
                    }
                    ChoiceChip("Высокое", settings.quality == "high") {
                        App.settings.update { it.copy(quality = "high") }
                    }
                    ChoiceChip("Обычное", settings.quality == "normal") {
                        App.settings.update { it.copy(quality = "normal") }
                    }
                }
            }
        }

        item {
            SettingsCard("Тема", "Тёмная, светлая или как в системе.") {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    ChoiceChip("Тёмная", settings.theme == "dark") {
                        App.settings.update { it.copy(theme = "dark") }
                    }
                    ChoiceChip("Светлая", settings.theme == "light") {
                        App.settings.update { it.copy(theme = "light") }
                    }
                    ChoiceChip("Системная", settings.theme == "system") {
                        App.settings.update { it.copy(theme = "system") }
                    }
                }
            }
        }

        item {
            SettingsCard("О приложении", "Lumen Mobile 0.1.0 — Android-версия плеера Lumen.") {
                Text(
                    "Сейчас играют SoundCloud и Яндекс.Музыка (с токеном). " +
                        "Поиск YouTube работает, а звук из YouTube появится на следующем этапе.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
    }
}

@Composable
private fun SettingsCard(
    title: String,
    description: String,
    content: @Composable () -> Unit,
) {
    Card(
        colors = CardDefaults.cardColors(
            containerColor = MaterialTheme.colorScheme.surfaceVariant,
        ),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(Modifier.padding(16.dp)) {
            Text(
                title,
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.SemiBold,
            )
            Spacer(Modifier.height(4.dp))
            Text(
                description,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            Spacer(Modifier.height(12.dp))
            content()
        }
    }
}

@Composable
private fun ChoiceChip(label: String, selected: Boolean, onClick: () -> Unit) {
    FilterChip(selected = selected, onClick = onClick, label = { Text(label) })
}

/**
 * Пользователь часто копирует не токен, а всю ссылку после входа
 * (`https://oauth.yandex.ru/#access_token=...`) — достаём токен сами.
 */
private fun extractAccessToken(value: String): String {
    val trimmed = value.trim()
    if (trimmed.isEmpty()) return ""
    val marker = "access_token="
    val index = trimmed.indexOf(marker)
    if (index < 0) return trimmed
    return trimmed.substring(index + marker.length)
        .substringBefore('&')
        .substringBefore('#')
        .trim()
}
