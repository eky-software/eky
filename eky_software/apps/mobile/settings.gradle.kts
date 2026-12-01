pluginManagement {
    buildscript {
        repositories {
            google {
                content {
                    includeModule("com.android.tools", "r8")
                }
            }
        }
        dependencies {
            classpath("com.android.tools:r8:9.1.57")
        }
    }
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}

rootProject.name = "eky-work-reports"
include(":app")
