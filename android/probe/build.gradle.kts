plugins {
    id("org.jetbrains.kotlin.jvm")
    id("org.jetbrains.kotlin.plugin.serialization")
    application
}

kotlin {
    jvmToolchain(17)
}

// Проверяем ровно те файлы, которые входят в APK: сеть и провайдеры
// не зависят от Android, поэтому их можно прогнать на обычной JVM.
val copySources = tasks.register<Copy>("copySources") {
    from("../app/src/main/java/com/kerryby/lumen/mobile/data/Track.kt")
    from("../app/src/main/java/com/kerryby/lumen/mobile/net") {
        include("Http.kt", "JsonExt.kt", "TunnelProxy.kt")
    }
    from("../app/src/main/java/com/kerryby/lumen/mobile/providers") {
        include("SoundCloud.kt", "Yandex.kt", "YouTube.kt")
    }
    into(layout.buildDirectory.dir("generated/sources"))
}

kotlin.sourceSets["main"].kotlin.srcDir(copySources)

dependencies {
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.7.3")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-core:1.9.0")
}

application {
    mainClass.set("probe.MainKt")
}
