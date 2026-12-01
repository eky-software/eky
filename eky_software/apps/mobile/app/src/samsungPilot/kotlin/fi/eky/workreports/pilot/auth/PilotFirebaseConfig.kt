package fi.eky.workreports.pilot.auth

import fi.eky.workreports.data.remote.RelayWorkReportTransport

internal class PilotFirebaseConfig private constructor(
    val appId: String,
    val apiKey: String,
    val projectId: String,
    val webClientId: String,
    val projectNumber: String,
    private val expectedCompanyId: String,
) {
    fun acceptsCompany(companyId: String): Boolean = companyId == expectedCompanyId

    companion object {
        private val androidAppId = Regex("""1:([0-9]+):android:[a-f0-9]+""")
        private val googleApiKey = Regex("""[A-Za-z0-9_-]+""")
        private val firebaseProjectId = Regex("""[a-z][a-z0-9-]{4,28}[a-z0-9]""")
        private val googleWebClientId =
            Regex("""([0-9]+)-[A-Za-z0-9_-]+\.apps\.googleusercontent\.com""")

        fun parse(
            appId: String,
            apiKey: String,
            projectId: String,
            webClientId: String,
            expectedCompanyId: String,
        ): PilotFirebaseConfig? {
            val appProjectNumber = androidAppId.matchEntire(appId)?.groupValues?.get(1)
            val oauthProjectNumber = googleWebClientId.matchEntire(webClientId)?.groupValues?.get(1)
            if (appProjectNumber == null || appProjectNumber != oauthProjectNumber) return null
            if (!googleApiKey.matches(apiKey) || !firebaseProjectId.matches(projectId)) return null

            if (!RelayWorkReportTransport.COMPANY_PATTERN.matches(expectedCompanyId)) return null

            return PilotFirebaseConfig(appId, apiKey, projectId, webClientId, appProjectNumber, expectedCompanyId)
        }
    }
}
