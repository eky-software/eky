package fi.eky.workreports.pilot.auth

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class PilotFirebaseConfigTest {
    @Test
    fun acceptsMatchingFirebaseAndroidAndWebOAuthConfiguration() {
        val config = parse()
        assertNotNull(config)
        assertEquals("123456789", config?.projectNumber)
        assertEquals("synthetic-project", config?.projectId)
        assertTrue(checkNotNull(config).acceptsCompany("synthetic-company"))
        assertFalse(config.acceptsCompany("Synthetic-company"))
    }

    @Test
    fun rejectsEachMissingValue() {
        assertNull(parse(appId = ""))
        assertNull(parse(apiKey = ""))
        assertNull(parse(projectId = ""))
        assertNull(parse(webClientId = ""))
        assertNull(parse(expectedCompanyId = ""))
    }

    @Test
    fun rejectsAnOAuthClientFromAnotherProject() {
        assertNull(parse(webClientId = "987654321-synthetic.apps.googleusercontent.com"))
    }

    @Test
    fun rejectsMalformedFirebaseAndOAuthValues() {
        assertNull(parse(appId = "1:123456789:ios:0123456789abcdef"))
        assertNull(parse(apiKey = "synthetic api key"))
        assertNull(parse(projectId = "https://example.invalid"))
        assertNull(parse(webClientId = "https://123456789-synthetic.apps.googleusercontent.com"))
        assertNull(parse(webClientId = "123456789-synthetic.apps.googleusercontent.com.example.invalid"))
    }

    @Test
    fun rejectsMalformedExpectedCompanyIds() {
        assertNull(parse(expectedCompanyId = " synthetic-company"))
        assertNull(parse(expectedCompanyId = "synthetic/company"))
        assertNull(parse(expectedCompanyId = "yritys-ä"))
        assertNull(parse(expectedCompanyId = "a".repeat(129)))
    }

    private fun parse(
        appId: String = "1:123456789:android:0123456789abcdef",
        apiKey: String = "synthetic-api-key",
        projectId: String = "synthetic-project",
        webClientId: String = "123456789-synthetic.apps.googleusercontent.com",
        expectedCompanyId: String = "synthetic-company",
    ): PilotFirebaseConfig? = PilotFirebaseConfig.parse(appId, apiKey, projectId, webClientId, expectedCompanyId)
}
