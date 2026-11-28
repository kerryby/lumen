package com.kerryby.lumen.mobile.ui

import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.kerryby.lumen.mobile.App
import com.kerryby.lumen.mobile.data.Provider
import com.kerryby.lumen.mobile.data.SearchOutcome
import com.kerryby.lumen.mobile.data.Track
import kotlinx.coroutines.delay

@Composable
fun SearchScreen() {
    val toast = rememberToaster()
    val library by App.library.state.collectAsState()
    val favoriteKeys = remember(library.favorites) { library.favorites.map { it.key }.toSet() }

    var query by rememberSaveable { mutableStateOf("") }
    var filter by rememberSaveable { mutableStateOf("all") }
    var outcome by remember { mutableStateOf<SearchOutcome?>(null) }
    var loading by remember { mutableStateOf(false) }
    var discover by remember { mutableStateOf<List<Track>>(emptyList()) }
    var discoverLoading by remember { mutableStateOf(true) }

    LaunchedEffect(Unit) {
        discover = runCatching { App.repository.discover(12) }.getOrDefault(emptyList())
        discoverLoading = false
    }

    LaunchedEffect(query, filter) {
        val text = query.trim()
        if (text.length < 2) {
            outcome = null
            loading = false
            return@LaunchedEffect
        }
        // Небольшая пауза: пока человек печатает, запросы не уходят на каждый символ.
        delay(400)
        loading = true
        val providers = when (filter) {
            "youtube" -> listOf(Provider.YOUTUBE)
            "soundcloud" -> listOf(Provider.SOUNDCLOUD)
            "yandex" -> listOf(Provider.YANDEX)
            else -> listOf(Provider.YOUTUBE, Provider.SOUNDCLOUD, Provider.YANDEX)
        }
        val result = App.repository.search(text, providers, 8)
        outcome = result
        loading = false
        if (result.errors.isNotEmpty()) {
            toast(
                result.errors.entries.joinToString("\n") { (provider, message) ->
                    "${provider.label}: $message"
                },
            )
        }
    }

    Column(Modifier.fillMaxSize()) {
        Column(Modifier.padding(start = 18.dp, end = 18.dp, top = 10.dp)) {
            Text(
                "Поиск",
                style = MaterialTheme.typography.headlineMedium,
                fontWeight = FontWeight.Bold,
            )
            Text(
                "YouTube, SoundCloud и Яндекс.Музыка",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            Spacer(Modifier.height(12.dp))
            OutlinedTextField(
                value = query,
                onValueChange = { query = it },
                modifier = Modifier.fillMaxWidth(),
                placeholder = { Text("Трек, исполнитель или альбом") },
                leadingIcon = { Icon(Icons.Rounded.Search, contentDescription = null) },
                trailingIcon = {
                    if (query.isNotEmpty()) {
                        IconButton(onClick = { query = "" }) {
                            Icon(Icons.Rounded.Close, contentDescription = "Очистить")
                        }
                    }
                },
                singleLine = true,
                shape = RoundedCornerShape(16.dp),
            )
            Spacer(Modifier.height(8.dp))
            Row(
                Modifier.horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                SourceChip("Все", filter == "all") { filter = "all" }
                SourceChip("YouTube", filter == "youtube") { filter = "youtube" }
                SourceChip("SoundCloud", filter == "soundcloud") { filter = "soundcloud" }
                SourceChip("Яндекс", filter == "yandex") { filter = "yandex" }
            }
        }

        if (loading) {
            LinearProgressIndicator(Modifier.fillMaxWidth())
        } else {
            Spacer(Modifier.height(4.dp))
        }

        Box(Modifier.weight(1f)) {
            val result = outcome
            when {
                query.trim().length < 2 -> DiscoverContent(
                    tracks = discover,
                    loading = discoverLoading,
                    favorites = favoriteKeys,
                )

                loading && result == null -> Box(
                    Modifier.fillMaxSize(),
                    contentAlignment = Alignment.Center,
                ) {
                    CircularProgressIndicator()
                }

                result != null -> ResultsContent(result, favoriteKeys)

                else -> Box(Modifier.fillMaxSize())
            }
        }
    }
}

@Composable
private fun SourceChip(label: String, selected: Boolean, onClick: () -> Unit) {
    FilterChip(selected = selected, onClick = onClick, label = { Text(label) })
}

@Composable
private fun ResultsContent(outcome: SearchOutcome, favorites: Set<String>) {
    if (outcome.total == 0) {
        EmptyState(
            "Ничего не нашлось",
            "Попробуйте другой запрос или выберите другой источник",
        )
        return
    }
    LazyColumn(
        Modifier.fillMaxSize(),
        contentPadding = PaddingValues(bottom = 12.dp),
    ) {
        outcome.groups.forEach { group ->
            item(key = "header-${group.provider.id}") {
                SectionTitle(group.provider)
            }
            itemsIndexed(group.tracks, key = { _, track -> track.key }) { index, track ->
                TrackRow(
                    track = track,
                    favorite = track.key in favorites,
                    onClick = { App.player.play(group.tracks, index) },
                    onFavorite = { App.library.toggleFavorite(track) },
                )
            }
        }
    }
}

@Composable
private fun DiscoverContent(tracks: List<Track>, loading: Boolean, favorites: Set<String>) {
    when {
        loading -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            CircularProgressIndicator()
        }

        tracks.isEmpty() -> EmptyState(
            "Начните с поиска",
            "Введите название трека или имя исполнителя",
        )

        else -> LazyColumn(
            Modifier.fillMaxSize(),
            contentPadding = PaddingValues(bottom = 12.dp),
        ) {
            item {
                Text(
                    "Популярное на SoundCloud",
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.SemiBold,
                    modifier = Modifier.padding(start = 20.dp, end = 20.dp, top = 18.dp, bottom = 6.dp),
                )
            }
            itemsIndexed(tracks, key = { _, track -> track.key }) { index, track ->
                TrackRow(
                    track = track,
                    favorite = track.key in favorites,
                    onClick = { App.player.play(tracks, index) },
                    onFavorite = { App.library.toggleFavorite(track) },
                )
            }
        }
    }
}
