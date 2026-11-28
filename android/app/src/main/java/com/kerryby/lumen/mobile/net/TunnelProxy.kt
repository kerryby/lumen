package com.kerryby.lumen.mobile.net

import kotlinx.coroutines.delay
import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.Proxy
import java.net.ProxySelector
import java.net.ServerSocket
import java.net.Socket
import java.net.SocketAddress
import java.net.URI
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.concurrent.thread

/**
 * Локальный HTTP CONNECT-прокси для YouTube.
 *
 * В некоторых сетях провайдер блокирует youtube.com по имени в TLS
 * ClientHello: TCP-соединение устанавливается, а дальше пакеты молча
 * теряются. Обход — разбить первый TLS-пакет на несколько записей
 * (TLS record fragmentation): DPI видит только начало рукопожатия,
 * а сервер спокойно собирает ClientHello обратно.
 *
 * Это тот же приём, что использует настольный Lumen, только прокси
 * живёт внутри приложения и слушает 127.0.0.1 на случайном порту.
 */
object TunnelProxy {
    private val FRAGMENT_SIZES = intArrayOf(1, 2, 3, 5, 8)
    private val started = AtomicBoolean(false)

    @Volatile
    var port: Int = 0
        private set

    private var server: ServerSocket? = null

    private val direct = listOf(Proxy.NO_PROXY)

    /**
     * Прокси-селектор для OkHttp: к YouTube — через локальный туннель,
     * ко всем остальным хостам — напрямую. Порт читается на каждый запрос,
     * поэтому клиент можно создавать до старта туннеля.
     */
    val selector: ProxySelector = object : ProxySelector() {
        override fun select(uri: URI): List<Proxy> {
            val host = uri.host?.lowercase() ?: return direct
            val activePort = port
            if (activePort == 0 || !needsTunnel(host)) return direct
            return listOf(Proxy(Proxy.Type.HTTP, InetSocketAddress("127.0.0.1", activePort)))
        }

        override fun connectFailed(uri: URI, address: SocketAddress, error: IOException) {
            // следующая попытка снова пойдёт через туннель
        }
    }

    private fun needsTunnel(host: String): Boolean =
        host == "youtube.com" ||
            host.endsWith(".youtube.com") ||
            host == "youtu.be" ||
            host.endsWith(".googlevideo.com") ||
            host.endsWith(".ytimg.com") ||
            host.endsWith(".ggpht.com") ||
            host.endsWith(".googleusercontent.com")

    fun start() {
        if (!started.compareAndSet(false, true)) return
        thread(name = "lumen-tunnel", isDaemon = true) { serve() }
    }

    suspend fun awaitPort(timeoutMs: Long = 4000): Int? {
        val deadline = System.currentTimeMillis() + timeoutMs
        while (System.currentTimeMillis() < deadline) {
            if (port != 0) return port
            delay(25)
        }
        return null
    }

    private fun serve() {
        try {
            val socket = ServerSocket(0, 64, InetAddress.getByName("127.0.0.1"))
            server = socket
            port = socket.localPort
            while (!socket.isClosed) {
                val client = try {
                    socket.accept()
                } catch (_: IOException) {
                    break
                }
                thread(name = "lumen-tunnel-conn", isDaemon = true) { handle(client) }
            }
        } catch (_: Exception) {
            // без туннеля приложение продолжит ходить напрямую
        }
    }

    private fun handle(client: Socket) {
        var upstream: Socket? = null
        try {
            client.soTimeout = 20_000
            client.tcpNoDelay = true
            val input = BufferedInputStream(client.getInputStream())
            val header = readHeaders(input) ?: return
            val requestLine = header.lineSequence().firstOrNull().orEmpty()
            val parts = requestLine.split(' ')
            if (parts.size < 2 || !parts[0].equals("CONNECT", ignoreCase = true)) return

            val target = parts[1]
            val separator = target.lastIndexOf(':')
            if (separator <= 0) return
            val host = target.substring(0, separator).trim('[', ']')
            val targetPort = target.substring(separator + 1).toIntOrNull() ?: 443
            if (host.isEmpty()) return

            val socket = Socket()
            upstream = socket
            socket.connect(InetSocketAddress(host, targetPort), 15_000)
            socket.tcpNoDelay = true
            socket.soTimeout = 0

            val clientOut = client.getOutputStream()
            clientOut.write("HTTP/1.1 200 Connection Established\r\n\r\n".toByteArray())
            clientOut.flush()
            client.soTimeout = 0

            val upOut = socket.getOutputStream()
            val upIn = socket.getInputStream()

            // Ответ сервера пересылаем без изменений.
            thread(name = "lumen-tunnel-down", isDaemon = true) {
                try {
                    val buffer = ByteArray(16 * 1024)
                    while (true) {
                        val read = upIn.read(buffer)
                        if (read < 0) break
                        clientOut.write(buffer, 0, read)
                        clientOut.flush()
                    }
                } catch (_: Exception) {
                    // соединение закрылось
                } finally {
                    runCatching { client.close() }
                    runCatching { socket.close() }
                }
            }

            // Первый пакет — ClientHello: дробим его на несколько записей.
            if (!forwardFirstRecord(input, upOut)) {
                return
            }
            val buffer = ByteArray(16 * 1024)
            while (true) {
                val read = input.read(buffer)
                if (read < 0) break
                upOut.write(buffer, 0, read)
                upOut.flush()
            }
        } catch (_: Exception) {
            // клиент отменил запрос — это нормально
        } finally {
            runCatching { upstream?.close() }
            runCatching { client.close() }
        }
    }

    /**
     * Читает первый TLS-пакет. Если это не рукопожатие, просто пересылает
     * прочитанное и возвращает false (дальше пойдёт обычная копия).
     */
    private fun forwardFirstRecord(input: InputStream, output: OutputStream): Boolean {
        val header = ByteArray(5)
        var read = 0
        while (read < 5) {
            val count = input.read(header, read, 5 - read)
            if (count < 0) return false
            read += count
        }
        if (header[0] != 0x16.toByte()) {
            output.write(header)
            output.flush()
            return false
        }
        val length = ((header[3].toInt() and 0xFF) shl 8) or (header[4].toInt() and 0xFF)
        val payload = ByteArray(length)
        var offset = 0
        while (offset < length) {
            val count = input.read(payload, offset, length - offset)
            if (count < 0) break
            offset += count
        }
        writeFragmented(header, payload, offset, output)
        return true
    }

    private fun writeFragmented(
        header: ByteArray,
        payload: ByteArray,
        length: Int,
        output: OutputStream,
    ) {
        var offset = 0
        for (size in FRAGMENT_SIZES) {
            if (offset >= length) break
            val end = minOf(offset + size, length)
            writeRecord(header, payload, offset, end - offset, output)
            offset = end
            // Небольшая пауза, чтобы DPI увидел отдельные пакеты.
            runCatching { Thread.sleep(2) }
        }
        if (offset < length) {
            writeRecord(header, payload, offset, length - offset, output)
        }
    }

    private fun writeRecord(
        header: ByteArray,
        payload: ByteArray,
        offset: Int,
        length: Int,
        output: OutputStream,
    ) {
        val record = ByteArray(5 + length)
        record[0] = header[0]
        record[1] = header[1]
        record[2] = header[2]
        record[3] = ((length shr 8) and 0xFF).toByte()
        record[4] = (length and 0xFF).toByte()
        System.arraycopy(payload, offset, record, 5, length)
        output.write(record)
        output.flush()
    }

    private fun readHeaders(input: InputStream): String? {
        val buffer = ByteArrayOutputStream(1024)
        var matched = 0
        while (buffer.size() < 16 * 1024) {
            val value = input.read()
            if (value < 0) return null
            buffer.write(value)
            matched = when {
                value == 13 && matched == 0 -> 1
                value == 10 && matched == 1 -> 2
                value == 13 && matched == 2 -> 3
                value == 10 && matched == 3 -> 4
                value == 13 -> 1
                else -> 0
            }
            if (matched == 4) {
                return buffer.toString("ISO-8859-1")
            }
        }
        return null
    }
}
