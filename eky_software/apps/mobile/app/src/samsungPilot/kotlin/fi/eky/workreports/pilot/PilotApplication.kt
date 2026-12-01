package fi.eky.workreports.pilot

import android.app.Application
import fi.eky.workreports.R
import fi.eky.workreports.pilot.auth.PilotFirebaseConfig
import fi.eky.workreports.pilot.auth.PilotFirebaseIdentity
import fi.eky.workreports.pilot.auth.PilotIdentity
import java.net.URL
import javax.net.ssl.HttpsURLConnection

open class PilotApplication : Application() {
    internal open fun pilotConfig(): PilotFirebaseConfig? =
        PilotFirebaseConfig.parse(
            appId = getString(R.string.pilot_firebase_app_id),
            apiKey = getString(R.string.pilot_firebase_api_key),
            projectId = getString(R.string.pilot_firebase_project_id),
            webClientId = getString(R.string.pilot_google_web_client_id),
            expectedCompanyId = getString(R.string.pilot_expected_company_id),
        )

    internal open fun createPilotIdentity(config: PilotFirebaseConfig): PilotIdentity =
        PilotFirebaseIdentity(this, config)

    internal open fun openPilotConnection(url: URL): HttpsURLConnection =
        url.openConnection() as HttpsURLConnection
}
