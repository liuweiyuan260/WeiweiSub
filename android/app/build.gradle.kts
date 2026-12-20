import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val keystorePropertiesFile = rootProject.file("keystore.properties")
val keystoreProperties = Properties().apply {
    if (keystorePropertiesFile.isFile) {
        keystorePropertiesFile.inputStream().use(::load)
    }
}

// ---------------------------------------------------------------------------
// Asset assembly:
//   web/                     -> assets/web/                (shared UI, copied at build time)
//   tools/model_registry.json-> assets/model_registry.json (ASR model catalogue)
//   _models/qwen/cpu/        -> assets/qwen/               (bundled Qwen3.5-0.8B, ONNX GenAI format)
//   app/src/main/assets/models/silero_vad.onnx             (bundled Silero VAD, ~2 MB)
//
// -PskipQwen=true produces a small "shell" APK for fast development; it does NOT
// bundle Qwen and /api/health reports qwen.bundled=false accordingly.
// ---------------------------------------------------------------------------
val projectRoot = rootProject.projectDir.parentFile
val webSrcDir = File(projectRoot, "web")
val fallbackWebDir = file("src/main/assets/fallback_web")
val registryFile = File(projectRoot, "tools/model_registry.json")
val qwenSrcDir = File(projectRoot, "_models/qwen/cpu")
// `generatedAssetsDir` is registered as an assets source root; web/qwen/registry are
// copied directly into it (so assets/web, assets/qwen, assets/model_registry.json).
val generatedAssetsDir = layout.buildDirectory.dir("generated/assets").get().asFile
val assetsOut = generatedAssetsDir
val skipQwen = (project.findProperty("skipQwen") as String?)?.toBoolean() ?: false

// Files that make up the ONNX Runtime GenAI CPU model. vision.* is optional for
// text-only usage but included when present so the model directory is complete.
val qwenRequired = listOf(
    "chat_template.jinja", "config.json", "embedding.onnx", "embedding.onnx.data",
    "genai_config.json", "model_config.json", "processor_config.json",
    "text.onnx", "text.onnx.data", "tokenizer.json", "tokenizer_config.json",
)
val qwenOptional = listOf("vision.onnx", "vision.onnx.data")

fun copyWebAssets() {
    val out = File(assetsOut, "web")
    out.deleteRecursively()
    out.mkdirs()
    val src = if (File(webSrcDir, "index.html").isFile) webSrcDir else fallbackWebDir
    src.copyRecursively(out, overwrite = true)
    logger.lifecycle("[weiweiSub] web assets <- ${src.absolutePath} (${out.walkTopDown().filter { it.isFile }.count()} files)")
}

fun copyRegistry() {
    val out = File(assetsOut, "model_registry.json")
    if (registryFile.isFile) {
        registryFile.copyTo(out, overwrite = true)
        logger.lifecycle("[weiweiSub] model_registry.json <- ${registryFile.absolutePath}")
    } else {
        out.delete()
        logger.lifecycle("[weiweiSub] model_registry.json not found; using built-in fallback registry")
    }
}

fun copyQwenAssets() {
    val out = File(assetsOut, "qwen")
    if (skipQwen) {
        out.deleteRecursively()
        logger.lifecycle("[weiweiSub] -PskipQwen=true: Qwen model assets NOT bundled")
        return
    }
    val missing = qwenRequired.filter { !File(qwenSrcDir, it).isFile }
    if (missing.isNotEmpty()) {
        out.deleteRecursively()
        logger.warn("[weiweiSub] WARNING: Qwen model incomplete in ${qwenSrcDir}; missing: $missing")
        return
    }
    out.mkdirs()
    val manifest = StringBuilder()
    manifest.append("{\n  \"files\": [\n")
    val entries = mutableListOf<String>()
    for (name in qwenRequired + qwenOptional) {
        val src = File(qwenSrcDir, name)
        if (!src.isFile) continue
        val dst = File(out, name)
        if (!dst.isFile || dst.length() != src.length() || dst.lastModified() < src.lastModified()) {
            src.copyTo(dst, overwrite = true)
        }
        entries.add("    {\"name\": \"$name\", \"sizeBytes\": ${src.length()}}")
    }
    manifest.append(entries.joinToString(",\n"))
    manifest.append("\n  ],\n  \"sizeBytes\": ${out.listFiles()?.sumOf { it.length() } ?: 0}\n}\n")
    File(out, "qwen_manifest.json").writeText(manifest.toString())
    logger.lifecycle("[weiweiSub] Qwen assets <- ${qwenSrcDir.absolutePath} (${File(out, "qwen_manifest.json").readText().length} byte manifest, ~${(out.listFiles()?.sumOf { it.length() } ?: 0) / 1048576} MB)")
}

tasks.register("syncWebAssets") {
    group = "weiweiSub"
    description = "Copy shared web/ UI into the APK assets at build time."
    doLast { copyWebAssets() }
}

tasks.register("syncModelRegistry") {
    group = "weiweiSub"
    description = "Copy tools/model_registry.json into the APK assets."
    doLast { copyRegistry() }
}

tasks.register("syncQwenAssets") {
    group = "weiweiSub"
    description = "Copy bundled Qwen3.5-0.8B ONNX GenAI model into APK assets (incremental copy)."
    doLast { copyQwenAssets() }
}

tasks.named("preBuild") {
    dependsOn("syncWebAssets", "syncModelRegistry", "syncQwenAssets")
}

android {
    namespace = "com.weiweisu.app"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.weiweisu.app"
        minSdk = 24
        targetSdk = 35
        versionCode = 5
        versionName = "1.0.4"
        // ABI filters live in buildTypes only: release = arm64-v8a, debug = arm64-v8a + x86_64.
        // (Putting them in defaultConfig unions with the buildType filters and would leak
        // x86_64 into the release APK.)
    }

    signingConfigs {
        if (keystoreProperties.isNotEmpty()) {
            create("release") {
                storeFile = rootProject.file(keystoreProperties.getProperty("storeFile"))
                storePassword = keystoreProperties.getProperty("storePassword")
                keyAlias = keystoreProperties.getProperty("keyAlias")
                keyPassword = keystoreProperties.getProperty("keyPassword")
                enableV1Signing = true
                enableV2Signing = true
            }
        }
    }

    buildTypes {
        debug {
            applicationIdSuffix = ".debug"
            versionNameSuffix = "-debug"
            ndk {
                // x86_64 is required by the emulator used for verification.
                abiFilters += listOf("arm64-v8a", "x86_64")
            }
        }
        release {
            // A release APK carries a 750+ MB model; R8/minification does not pay off
            // and risks stripping reflection-based GenAI / sherpa JNI bindings.
            isMinifyEnabled = false
            isShrinkResources = false
            ndk {
                // Phones are 64-bit ARM only; keeps the APK smaller.
                abiFilters += listOf("arm64-v8a")
            }
            signingConfig = signingConfigs.findByName("release")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    buildFeatures {
        buildConfig = true
    }

    sourceSets {
        getByName("main") {
            assets.srcDirs("src/main/assets", generatedAssetsDir)
        }
    }

    packaging {
        resources {
            excludes += "/META-INF/{AL2.0,LGPL2.1}"
            excludes += "META-INF/*.kotlin_module"
        }
        jniLibs {
            // Extract native libraries on install; FFmpegKit and sherpa expect real
            // files in nativeLibraryDir (and GenAI's ORT loader dlopens them).
            useLegacyPackaging = true
            pickFirsts += listOf(
                "lib/**/libc++_shared.so",
                "lib/**/libonnxruntime.so",
            )
        }
    }

    androidResources {
        // Do not deflate the huge ONNX weights: keeps APK build/install fast and
        // lets us extract the bundled model with a plain stream copy.
        noCompress += listOf("onnx", "data", "bin")
    }

    testOptions {
        unitTests {
            // Lets JVM unit tests exercise pure-Kotlin Android-adjacent code (e.g. the
            // HTTP server calls android.util.Log) without an emulator; no test relies on
            // stub return values beyond logging.
            isReturnDefaultValues = true
        }
    }

    lint {
        abortOnError = false
        checkReleaseBuilds = false
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.activity:activity-ktx:1.10.0")
    // Pin the lifecycle/coroutines versions available in the shared offline Gradle cache
    // (activity-ktx 1.10.0 otherwise asks for lifecycle 2.6.2 / coroutines 1.7.3).
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.8.7")
    implementation("androidx.lifecycle:lifecycle-viewmodel-ktx:2.8.7")
    implementation("androidx.lifecycle:lifecycle-viewmodel-savedstate:2.8.7")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")
    implementation("androidx.collection:collection:1.4.4")

    // FFmpegKit 8.1.7 (maintained drop-in fork, same com.arthenica.ffmpegkit API):
    // FFmpeg 8 + libass + fontconfig + freetype + libopenh264; native libs are
    // 16 KB page-size aligned (old 6.0-2.LTS libs are 4 KB aligned and fail to
    // load on 16 KB-page devices, incl. some HarmonyOS / Android 15+ phones).
    implementation(files("libs/ffmpeg-kit-full-8.1.7.aar"))
    // FFmpegKitConfig's static initializer requires smart-exception; the AAR does
    // not bundle it. Without these two JARs FFmpegKitConfig fails with
    // NoClassDefFoundError and FFmpeg is reported as "unknown".
    implementation(files("libs/smart-exception-java-0.2.1.jar"))
    implementation(files("libs/smart-exception-common-0.2.1.jar"))
    // sherpa-onnx 2.0.4 (static-link-onnxruntime variant): VAD + offline ASR
    // (SenseVoice / Paraformer / Whisper). ORT is linked into libsherpa-onnx-jni.so,
    // so it does not collide with the ONNX Runtime AAR used by GenAI.
    implementation(files("libs/sherpa-onnx-static-link-onnxruntime-2.0.4.aar"))
    // ONNX Runtime 1.32.0 (libonnxruntime.so + Java API) required by GenAI 0.20.0.
    implementation(files("libs/onnxruntime-android-1.32.0.aar"))
    // ONNX Runtime GenAI 0.20.0 Android AAR (Qwen3.5-0.8B local typo correction).
    implementation(files("libs/onnxruntime-genai-android-0.20.0.aar"))

    // Pure-Kotlin JVM tests for cue building, subtitle export, ASS and Qwen post-processing.
    testImplementation("junit:junit:4.13.2")
}
