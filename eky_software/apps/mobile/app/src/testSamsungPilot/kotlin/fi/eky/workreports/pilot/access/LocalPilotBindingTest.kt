package fi.eky.workreports.pilot.access

import fi.eky.workreports.application.VerifiedDraftBinding
import fi.eky.workreports.pilot.auth.PilotFirebaseConfig
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class LocalPilotBindingTest {
    private val saved = mapOf(
        "environment" to "synthetic-project",
        "project" to "synthetic-project",
        "uid" to "synthetic-uid",
        "company" to "synthetic-company",
        "canQueue" to true,
    )

    @Test
    fun restoresTheSameCompanyBindingWithItsSavedQueuePermission() {
        val access = LocalPilotBinding.readSavedAccess(saved, config("synthetic-company"), "synthetic-uid")
        assertEquals(
            LocalDraftAccess(
                VerifiedDraftBinding("synthetic-project", "synthetic-project", "synthetic-uid", "synthetic-company"),
                canQueue = true,
            ),
            access,
        )
    }

    @Test
    fun rejectsAnOlderBindingForAnotherCompany() {
        assertNull(LocalPilotBinding.readSavedAccess(saved, config("other-company"), "synthetic-uid"))
    }

    private fun config(company: String): PilotFirebaseConfig = checkNotNull(PilotFirebaseConfig.parse(
        "1:123456789:android:0123456789abcdef",
        "synthetic-api-key",
        "synthetic-project",
        "123456789-synthetic.apps.googleusercontent.com",
        company,
    ))
}
