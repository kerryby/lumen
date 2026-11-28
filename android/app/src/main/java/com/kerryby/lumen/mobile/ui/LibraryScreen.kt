package com.kerryby.lumen.mobile.ui

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Tab
import androidx.compose.material3.TabRow
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.kerryby.lumen.mobile.App

@Composable
fun LibraryScreen() {
    val library by App.library.state.collectAsState()
    val favoriteKeys = remember(library.favorites) { library.favorites.map { it.key }.toSet() }
    var tab by rememberSaveable { mutableIntStateOf(0) }
    val items = if (tab == 0) library.favorites else library.history

    Column(Modifier.fillMaxSize()) {
        Column(Modifier.padding(horizontal = 18.dp, vertical = 10.dp)) {
            Text(
                "Библиотека",
                style = MaterialTheme.typography.headlineMedium,
                fontWeight = FontWeight.Bold,
            )
            Text(
                "Избранное и история прослушивания",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }

        TabRow(
            selectedTabIndex = tab,
            containerColor = Color.Transparent,
        ) {
            Tab(
                selected = tab == 0,
                onClick = { tab = 0 },
                text = { Text("Избранное · ${library.favorites.size}") },
            )
            Tab(
                selected = tab == 1,
                onClick = { tab = 1 },
                text = { Text("История") },
            )
        }

        if (items.isEmpty()) {
            EmptyState(
                if (tab == 0) "Пока пусто" else "История пуста",
                if (tab == 0) {
                    "Нажмите на сердечко рядом с треком, чтобы сохранить его"
                } else {
                    "Здесь появятся треки, которые вы слушали"
                },
            )
        } else {
            LazyColumn(
                Modifier.fillMaxSize(),
                contentPadding = PaddingValues(bottom = 12.dp),
            ) {
                itemsIndexed(items, key = { _, track -> track.key }) { index, track ->
                    TrackRow(
                        track = track,
                        favorite = track.key in favoriteKeys,
                        onClick = { App.player.play(items, index) },
                        onFavorite = { App.library.toggleFavorite(track) },
                    )
                }
                if (tab == 1) {
                    item {
                        TextButton(
                            onClick = { App.library.clearHistory() },
                            modifier = Modifier.padding(horizontal = 20.dp, vertical = 8.dp),
                        ) {
                            Text("Очистить историю")
                        }
                    }
                }
            }
        }
    }
}
