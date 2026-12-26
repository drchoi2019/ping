plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// The game itself lives in the PinG folder and is shared with the web and Mac versions.
val copyWeb = tasks.register<Copy>("copyWeb") {
    from(listOf("index.html", "version.json", "version.js", "samples.js", "beat.js", "audio.js", "game.js", "icon.png").map { file("../../$it") })
    into(layout.buildDirectory.dir("web"))
}
tasks.named("preBuild") { dependsOn(copyWeb) }

android {
    namespace = "com.chs.ping"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.chs.ping"
        minSdk = 31
        targetSdk = 36
        versionCode = 10
        versionName = "2.2"
    }
    sourceSets["main"].assets.srcDir(layout.buildDirectory.dir("web").get().asFile)

    // Sign with the keystore kept in the project so reinstalls keep working on any Mac.
    signingConfigs {
        getByName("debug") {
            storeFile = file("../keystore/debug.keystore")
            storePassword = "android"
            keyAlias = "androiddebugkey"
            keyPassword = "android"
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

kotlin {
    compilerOptions {
        jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17)
    }
}
