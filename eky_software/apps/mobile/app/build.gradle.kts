import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    id("com.android.application") version "8.13.2"
    id("org.jetbrains.kotlin.android") version "2.4.21"
    id("org.jetbrains.kotlin.plugin.compose") version "2.4.21"
    id("com.google.devtools.ksp") version "2.3.6"
}

abstract class StageSamsungPilotConfig : DefaultTask() {
    @get:InputFile
    @get:PathSensitive(PathSensitivity.NONE)
    abstract val configFile: RegularFileProperty

    @get:OutputDirectory
    abstract val outputDirectory: DirectoryProperty

    @TaskAction
    fun stageConfig() {
        val destination = outputDirectory.file("values/pilot_firebase_config.xml").get().asFile
        configFile.get().asFile.copyTo(destination, overwrite = true)
    }
}

val privatePilotConfig = rootProject.layout.projectDirectory.file(
    "../../.eky-local/work-reports/android-pilot/res/values/pilot_firebase_config.xml",
)
val defaultPilotConfig = layout.projectDirectory.file("src/samsungPilotDefaults/res/values/pilot_firebase_config.xml")

android {
    namespace = "fi.eky.workreports"
    compileSdk = 36

    defaultConfig {
        applicationId = "fi.eky.workreports"
        minSdk = 26
        targetSdk = 36
        versionCode = 1
        versionName = "0.1.0"
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }
    buildTypes {
        getByName("release") {
            isMinifyEnabled = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
        }
        debug {
            applicationIdSuffix = ".offline"
        }
        create("samsungPilot") {
            initWith(getByName("release"))
            isDebuggable = false
            signingConfig = null
            matchingFallbacks += "release"
        }
    }
    sourceSets["androidTest"].assets.srcDir(rootProject.file("../work-report-relay/test/fixtures"))

    buildFeatures {
        compose = true
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

androidComponents {
    onVariants(selector().withBuildType("samsungPilot")) { variant ->
        val stageConfig = tasks.register<StageSamsungPilotConfig>("stageSamsungPilotConfig") {
            configFile.set(if (privatePilotConfig.asFile.isFile) privatePilotConfig else defaultPilotConfig)
        }
        variant.sources.res?.addGeneratedSourceDirectory(stageConfig, StageSamsungPilotConfig::outputDirectory)
    }
}

kotlin {
    compilerOptions.jvmTarget.set(JvmTarget.JVM_17)
}

ksp {
    arg("room.schemaLocation", layout.projectDirectory.dir("schemas").asFile.path)
}

dependencyLocking {
    lockAllConfigurations()
}

dependencies {
    val composeBom = platform("androidx.compose:compose-bom:2025.12.00")
    implementation(composeBom)
    implementation("androidx.compose.foundation:foundation")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.ui:ui")
    implementation("androidx.activity:activity-compose:1.12.2")
    implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.10.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.10.2")

    implementation("androidx.room:room-runtime:2.8.5")
    ksp("androidx.room:room-compiler:2.8.5")

    debugImplementation("androidx.work:work-runtime:2.12.0")

    add("samsungPilotImplementation", platform("com.google.firebase:firebase-bom:35.2.0"))
    add("samsungPilotImplementation", "com.google.firebase:firebase-auth")
    add("samsungPilotImplementation", "com.google.firebase:firebase-appcheck-playintegrity")
    add("samsungPilotImplementation", "androidx.credentials:credentials:1.6.0")
    add("samsungPilotImplementation", "androidx.credentials:credentials-play-services-auth:1.6.0")
    add("samsungPilotImplementation", "com.google.android.libraries.identity.googleid:googleid:1.2.1")

    testImplementation("junit:junit:4.13.2")
    androidTestImplementation(composeBom)
    androidTestImplementation("androidx.compose.ui:ui-test-junit4")
    androidTestImplementation("androidx.test:runner:1.7.0")
}
