package com.kerryby.lumen.mobile.net

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.jsonObject
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.util.concurrent.TimeUnit

class ApiException(message: String) : Exception(message)

object Http {
    // Обычный десктопный User-Agent: SoundCloud и Яндекс отдают полные
    // метаданные, а InnerTube отвечает так же, как браузеру.
    const val USER_AGENT =
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
            "(KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"

    val json = Json {
        ignoreUnknownKeys = true
        isLenient = true
        explicitNulls = false
        coerceInputValues = true
    }

    val client: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .proxySelector(TunnelProxy.selector)
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(30, TimeUnit.SECONDS)
            .writeTimeout(30, TimeUnit.SECONDS)
            .followRedirects(true)
            .build()
    }

    suspend fun text(
        url: String,
        headers: Map<String, String> = emptyMap(),
        client: OkHttpClient = this.client,
    ): String = withContext(Dispatchers.IO) {
        val request = Request.Builder().url(url).apply {
            header("User-Agent", USER_AGENT)
            headers.forEach { (name, value) -> header(name, value) }
        }.build()
        client.newCall(request).execute().use { response ->
            val body = response.body?.string().orEmpty()
            if (!response.isSuccessful) {
                throw ApiException("Сервис ответил HTTP ${response.code}")
            }
            body
        }
    }

    suspend fun json(
        url: String,
        headers: Map<String, String> = emptyMap(),
        client: OkHttpClient = this.client,
    ): JsonElement = json.parseToJsonElement(text(url, headers, client))

    suspend fun postJson(
        url: String,
        body: String,
        headers: Map<String, String> = emptyMap(),
        client: OkHttpClient = this.client,
    ): JsonElement = withContext(Dispatchers.IO) {
        val request = Request.Builder()
            .url(url)
            .post(body.toRequestBody("application/json; charset=utf-8".toMediaType()))
            .apply {
                header("User-Agent", USER_AGENT)
                headers.forEach { (name, value) -> header(name, value) }
            }
            .build()
        client.newCall(request).execute().use { response ->
            val payload = response.body?.string().orEmpty()
            if (!response.isSuccessful) {
                throw ApiException("Сервис ответил HTTP ${response.code}")
            }
            json.parseToJsonElement(payload)
        }
    }

    fun asObject(element: JsonElement): JsonElement = element.jsonObject
}
