plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// ---- Tài nguyên lấy nguyên từ bản AutoColor Windows đã bung (không sửa, chỉ chép vào APK lúc build) ----
val acRoot = file((findProperty("autocolor.root") as String?) ?: "C:/Tool AFF/autocolor")
val acGenAssets: File = layout.buildDirectory.dir("generated/acAssets").get().asFile
val acGenRes: File = layout.buildDirectory.dir("generated/acRes").get().asFile

val acCheckRoot = tasks.register("acCheckRoot") {
    doLast {
        for (p in listOf("sea/assets/public/index.html", "app/vendor/models", "app/Preset BST1", "app/Thu vien preset")) {
            if (!File(acRoot, p).exists()) throw GradleException("Thiếu $p trong autocolor.root = $acRoot (sửa gradle.properties)")
        }
    }
}
// Preset có tên file Unicode / bắt đầu bằng "_" → aapt có thể bỏ qua: đóng thành một zip, app giải nén lần đầu chạy.
val acZipPresets = tasks.register<Zip>("acZipPresets") {
    dependsOn(acCheckRoot)
    archiveFileName.set("presets.zip")
    destinationDirectory.set(layout.buildDirectory.dir("generated/acPresetZip"))
    isPreserveFileTimestamps = false
    isReproducibleFileOrder = true
    metadataCharset = "UTF-8"
    from(File(acRoot, "app/Preset BST1")) { into("Preset BST1") }
    from(File(acRoot, "app/Thu vien preset")) { into("Thu vien preset") }
}
val acSyncAssets = tasks.register<Sync>("acSyncAssets") {
    dependsOn(acCheckRoot)
    from(File(acRoot, "sea/assets/public")) { into("public") }
    from(File(acRoot, "app/vendor/models")) { into("models") }
    from(acZipPresets)
    into(acGenAssets)
}
val acSyncRes = tasks.register<Copy>("acSyncRes") {
    dependsOn(acCheckRoot)
    from(File(acRoot, "sea/assets/public/app-icon.png")) { rename { "ic_launcher.png" } }
    into(File(acGenRes, "mipmap-xxxhdpi"))
}
tasks.named("preBuild") { dependsOn(acSyncAssets, acSyncRes) }

android {
    namespace = "vn.autocolor.mobile"
    compileSdk = 33

    defaultConfig {
        applicationId = "vn.autocolor.mobile"
        minSdk = 29 // Android 10: máy test Samsung SM-M205G; Redmi 10 chạy Android 11+
        targetSdk = 33
        versionCode = 1002806 // 10028 (AutoColor 1.0.28) × 100 + bản mobile
        versionName = "1.0.28-mobile.6"
        ndk { abiFilters += "arm64-v8a" }
        externalNativeBuild {
            cmake {
                cppFlags += listOf("-std=c++17", "-fexceptions", "-frtti", "-O2")
                arguments += listOf("-DANDROID_STL=c++_static")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            // Bản cài riêng cho máy của bạn: ký bằng khóa debug để cài thẳng qua adb / file APK.
            signingConfig = signingConfigs.getByName("debug")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }

    externalNativeBuild {
        cmake {
            path = file("src/main/cpp/CMakeLists.txt")
            version = "3.22.1"
        }
    }
    // Model / wasm / zip để nguyên (không nén) để đọc thẳng từ APK theo luồng, không tốn RAM.
    androidResources { noCompress += listOf("onnx", "task", "tflite", "wasm", "zip") }

    sourceSets["main"].assets.srcDir(acGenAssets)
    sourceSets["main"].res.srcDir(acGenRes)
}

dependencies {
    // Nhận diện khuôn mặt offline (model nằm trong APK) – thay cho Windows.Media.FaceAnalysis của bản Windows.
    implementation("com.google.mlkit:face-detection:16.1.5")
    // ONNX Runtime gốc (nhiều luồng, không giới hạn bộ nhớ WASM) cho chọn vật (SAM), xóa vật (LaMa), phân vùng mặt.
    implementation("com.microsoft.onnxruntime:onnxruntime-android:1.20.0")
}
