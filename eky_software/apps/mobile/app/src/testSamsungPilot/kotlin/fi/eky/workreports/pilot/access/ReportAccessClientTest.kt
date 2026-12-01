package fi.eky.workreports.pilot.access

import fi.eky.workreports.application.VerifiedDraftBinding
import fi.eky.workreports.data.remote.VerifiedReportAccess
import java.io.ByteArrayInputStream
import java.net.URL
import java.security.cert.Certificate
import javax.net.ssl.HttpsURLConnection
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ReportAccessClientTest {
    @Test
    fun sendsBodylessGetWithBothTokensAndRefusesToFollowRedirect() {
        val connection = FakeConnection(302)
        var requests = 0
        val client = ReportAccessClient(::acceptsCompany, open = { url ->
            requests++
            assertEquals("https", url.protocol)
            assertEquals("europe-north1-eky-projekti.cloudfunctions.net", url.host)
            assertEquals("/workerReportAccess/v1/me/report-access", url.path)
            assertNull(url.query)
            connection
        })
        assertEquals(ReportAccessResult.Unavailable, client.check(PROJECT, UID, "synthetic.id", "synthetic.proof"))
        assertEquals(1, requests)
        assertEquals("GET", connection.requestMethod)
        assertFalse(connection.doOutput)
        assertFalse(connection.instanceFollowRedirects)
        assertFalse(connection.useCaches)
        assertEquals("Bearer synthetic.id", connection.getRequestProperty("Authorization"))
        assertEquals("synthetic.proof", connection.getRequestProperty("X-Firebase-AppCheck"))
        assertNull(connection.getRequestProperty("X-Eky-Expected-Company"))
        assertTrue(connection.closed)
        assertFalse(connection.bodyRead)
    }

    @Test
    fun rejectsErrorBodiesAndOversizedSuccessfulResponsesBeforeVerification() {
        for (status in listOf(401, 403, 500)) {
            val connection = FakeConnection(status)
            val client = ReportAccessClient(::acceptsCompany, open = { connection })
            val expected = if (status == 500) ReportAccessResult.Unavailable else ReportAccessResult.Denied
            assertEquals(expected, client.check(PROJECT, UID, "synthetic.id", "synthetic.proof"))
            assertFalse(connection.bodyRead)
            assertTrue(connection.closed)
        }
        val connection = FakeConnection(200, size = 4097)
        val client = ReportAccessClient(::acceptsCompany, open = { connection }, verify = { _, _, _ ->
            throw AssertionError("Oversized body reached verifier")
        })
        assertEquals(ReportAccessResult.Unavailable, client.check(PROJECT, UID, "synthetic.id", "synthetic.proof"))
        assertTrue(connection.closed)
    }

    @Test
    fun returnsTheVerifiedBindingAndPreservesSubmitPermission() {
        val expected = VerifiedReportAccess(VerifiedDraftBinding(PROJECT, PROJECT, UID, COMPANY), false)
        val connection = FakeConnection(200, size = 4096)
        val client = ReportAccessClient(::acceptsCompany, open = { connection }, verify = { body, project, uid ->
            assertEquals(4096, body.size)
            assertEquals(PROJECT, project)
            assertEquals(UID, uid)
            expected
        })
        assertEquals(ReportAccessResult.Verified(expected), client.check(PROJECT, UID, "synthetic.id", "synthetic.proof"))
    }

    @Test
    fun deniesOtherwiseVerifiedAccessForADifferentCompany() {
        val connection = FakeConnection(200, size = 1)
        val client = ReportAccessClient(::acceptsCompany, open = { connection }, verify = { _, project, uid ->
            VerifiedReportAccess(VerifiedDraftBinding(project, project, uid, "other-company"), true)
        })
        assertEquals(ReportAccessResult.Denied, client.check(PROJECT, UID, "synthetic.id", "synthetic.proof"))
        assertTrue(connection.closed)
    }

    private fun acceptsCompany(companyId: String) = companyId == COMPANY

    @Test
    fun invalidTokenAndWrongProjectNeverOpenConnection() {
        val client = ReportAccessClient(::acceptsCompany, open = { throw AssertionError("Unexpected connection") })
        assertEquals(ReportAccessResult.Unavailable, client.check("other-project", UID, "synthetic.id", "synthetic.proof"))
        assertEquals(ReportAccessResult.Unavailable, client.check(PROJECT, UID, "synthetic.id", "invalid proof"))
    }

    private class FakeConnection(status: Int, private val size: Int = 0) :
        HttpsURLConnection(URL("https://example.invalid")) {
        var closed = false
        var bodyRead = false

        init {
            responseCode = status
        }

        override fun getHeaderField(name: String?) = if (name == "Cache-Control") "no-store" else null
        override fun getContentType() = "application/json; charset=utf-8"
        override fun getInputStream() = ByteArrayInputStream(ByteArray(size)).also { bodyRead = true }
        override fun disconnect() { closed = true }
        override fun usingProxy() = false
        override fun connect() = Unit
        override fun getCipherSuite() = ""
        override fun getLocalCertificates(): Array<Certificate>? = null
        override fun getServerCertificates(): Array<Certificate> = emptyArray()
    }

    private companion object {
        const val PROJECT = "eky-projekti"
        const val UID = "synthetic-uid"
        const val COMPANY = "synthetic-company"
    }
}
