package fi.eky.workreports.data.local

import android.os.Process
import androidx.room.Room
import androidx.test.platform.app.InstrumentationRegistry
import fi.eky.workreports.application.DeliveryAttemptResult
import fi.eky.workreports.application.DeliveryFailure
import fi.eky.workreports.application.DraftDeliveryState
import fi.eky.workreports.application.SubmitDraftResult
import fi.eky.workreports.application.VerifiedDeliverySession
import fi.eky.workreports.application.VerifiedDraftBinding
import fi.eky.workreports.application.WorkReportDrafts
import fi.eky.workreports.application.WorkReportOutbox
import fi.eky.workreports.data.remote.InvalidRelayResponse
import fi.eky.workreports.data.remote.RelayResponseReader
import fi.eky.workreports.data.remote.RelayWorkReportTransport
import fi.eky.workreports.domain.DraftContent
import fi.eky.workreports.domain.DraftSite
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.IOException
import java.net.URL
import java.security.MessageDigest
import java.security.cert.Certificate
import java.util.Properties
import java.util.UUID
import javax.net.ssl.HttpsURLConnection
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class ForegroundPilotDeliveryTest {
    private val context = InstrumentationRegistry.getInstrumentation().targetContext
    private val evidence = File(context.noBackupFilesDir, "foreground-delivery.properties")
    private val binding = VerifiedDraftBinding("pilot-test", "pilot-test", "test-worker", "test-company")
    private var elapsed = 0L
    private val clock = OutboxClock { OutboxClockReading("test-boot", elapsed) }

    @Test
    fun verifiedAccessCarriesTheExactBindingAndSubmitPermission() {
        fun access(uid: String, company: String, action: String): ByteArray =
            """{"responseVersion":1,"source":{"environmentId":"pilot-test","firebaseProjectId":"pilot-test","cloudCompanyId":"$company"},"uid":"$uid","actions":["$action"]}"""
                .toByteArray()
        fun verify(bytes: ByteArray) =
            RelayResponseReader.access(bytes, binding.firebaseProjectId, binding.uid) { it == binding.cloudCompanyId }

        val result = verify(access(binding.uid, binding.cloudCompanyId, "submitOwn"))
        assertEquals(binding, result.binding)
        assertTrue(result.canSubmit)
        assertFalse(verify(access(binding.uid, binding.cloudCompanyId, "readOwn")).canSubmit)
        assertThrows(InvalidRelayResponse::class.java) { verify(access("other-worker", binding.cloudCompanyId, "submitOwn")) }
        assertThrows(InvalidRelayResponse::class.java) { verify(access(binding.uid, "other-company", "submitOwn")) }
    }

    @Test
    fun deferredAuthenticationConfirmationCannotReleaseAnotherSession() {
        Room.inMemoryDatabaseBuilder(context, DraftDatabase::class.java).build().useDatabase { database ->
            val queue = RoomWorkReportQueue(database, clock)
            val locked = enqueueReport(database, queue)
            val claim = checkNotNull(queue.claim(binding, locked.reportId))
            queue.finish(binding, claim, DeliveryAttemptResult.ActionRequired(DeliveryFailure.AUTHENTICATION))
            elapsed = 30_000

            val old = session()
            val retired = ForegroundWorkReportDelivery(old, queue) { _, _, _ ->
                error("A retired session reached transport")
            }
            retired.confirmAuthentication()
            old.close()
            runBlocking { retired.deliverPending() }
            assertEquals(DeliveryFailure.AUTHENTICATION, queue.read(binding, locked.reportId)?.failure)

            var submissions = 0
            val current = ForegroundWorkReportDelivery(session(), queue) { _, _, reservePost ->
                check(reservePost())
                submissions++
                DeliveryAttemptResult.Accepted(RECEIVED_AT)
            }
            runBlocking { current.deliverPending() }
            assertEquals(0, submissions)
            current.confirmAuthentication()
            assertEquals(DeliveryFailure.AUTHENTICATION, queue.read(binding, locked.reportId)?.failure)

            runBlocking { current.deliverPending() }
            assertEquals(1, submissions)
            assertEquals(DraftDeliveryState.RECEIVED, queue.read(binding, locked.reportId)?.state)
        }
    }

    @Test
    fun submitAndLoseReceipt() {
        assertFalse("Run on a fresh synthetic installation", evidence.exists())
        database().useDatabase { database ->
            val queue = RoomWorkReportQueue(database, clock)
            val locked = enqueueReport(database, queue)
            val report = checkNotNull(queue.read(binding, locked.reportId))
            assertEquals(DraftDeliveryState.QUEUED, report.state)
            val route = Submission(lostReceipt = true)
            deliver(session(), queue, route)
            assertArrayEquals(report.body, route.sent.toByteArray())
            assertEquals(DraftDeliveryState.RETRY_WAIT, queue.read(binding, locked.reportId)?.state)
            assertNull(queue.read(binding, locked.reportId)?.cloudReceivedAt)
            Properties().apply {
                setProperty("pid", Process.myPid().toString())
                setProperty("reportId", locked.reportId.toString())
                setProperty("queueId", locked.queueId.toString())
                setProperty("body", sha256(route.sent.toByteArray()))
                evidence.outputStream().use { store(it, null) }
            }
        }
    }

    @Test
    fun replayAfterProcessStopOnlyWithTheOriginalBinding() {
        val first = Properties().apply { evidence.inputStream().use(::load) }
        assertNotEquals(first.getProperty("pid"), Process.myPid().toString())
        val id = UUID.fromString(first.getProperty("reportId"))
        elapsed = 30_000
        database().useDatabase { database ->
            val queue = RoomWorkReportQueue(database, clock)
            val initial = checkNotNull(queue.read(binding, id))
            assertEquals(first.getProperty("queueId"), initial.queueId.toString())
            assertEquals(first.getProperty("body"), sha256(initial.body))
            assertEquals(DraftDeliveryState.RETRY_WAIT, initial.state)
            for (alien in listOf(binding.copy(uid = "other-worker"), binding.copy(cloudCompanyId = "other-company"))) {
                assertTrue(WorkReportDrafts(alien, RoomDraftStore(database)).list().isEmpty())
                assertNull(queue.read(alien, id))
                runBlocking {
                    ForegroundWorkReportDelivery(session(alien), queue) { _, _, _ ->
                        error("Foreign session reached transport")
                    }.deliverPending()
                }
            }
            runBlocking {
                ForegroundWorkReportDelivery(session(canSubmit = false), queue) { _, _, _ ->
                    error("Read-only session reached transport")
                }.deliverPending()
            }

            val oldSession = session()
            val oldReceipt = Submission(receipt = receipt(id)) { oldSession.close() }
            deliver(oldSession, queue, oldReceipt)
            assertArrayEquals(initial.body, oldReceipt.sent.toByteArray())
            assertEquals(DraftDeliveryState.RETRY_WAIT, queue.read(binding, id)?.state)
            assertNull(queue.read(binding, id)?.cloudReceivedAt)

            elapsed = 60_000
            val valid = Submission(receipt = receipt(id)) {
                // A valid response is available but the receipt has not reached Room yet.
                assertEquals(DraftDeliveryState.RETRY_WAIT, queue.read(binding, id)?.state)
                assertNull(queue.read(binding, id)?.cloudReceivedAt)
            }
            deliver(session(), queue, valid)
            assertArrayEquals(initial.body, valid.sent.toByteArray())
            val received = checkNotNull(queue.read(binding, id))
            assertEquals(initial.queueId, received.queueId)
            assertEquals(id, received.reportId)
            assertEquals(DraftDeliveryState.RECEIVED, received.state)
            assertEquals(RECEIVED_AT, received.cloudReceivedAt)
            assertEquals(3, received.attempts)
            assertEquals(DraftDeliveryState.RECEIVED, WorkReportDrafts(binding, RoomDraftStore(database)).list().single().deliveryState)
        }
        database().useDatabase { database ->
            val received = RoomWorkReportQueue(database, clock).read(binding, id)
            assertEquals(DraftDeliveryState.RECEIVED, received?.state)
            assertEquals(RECEIVED_AT, received?.cloudReceivedAt)
        }
    }

    private fun enqueueReport(database: DraftDatabase, queue: RoomWorkReportQueue): SubmitDraftResult.Locked {
        val drafts = WorkReportDrafts(binding, RoomDraftStore(database))
        val draft = drafts.create()
        val saved = drafts.save(
            draft.reportId,
            draft.revision,
            DraftContent(
                title = "Test report",
                site = DraftSite("Synthetic site", "Test address"),
                officeMessage = "Synthetic message",
            ),
        )
        return WorkReportOutbox(binding, queue).queue(checkNotNull(saved)) as SubmitDraftResult.Locked
    }

    private fun deliver(session: VerifiedDeliverySession, queue: RoomWorkReportQueue, route: Submission) {
        val transport = RelayWorkReportTransport(
            session.binding,
            URL("https://example.invalid/workerReportSubmit${RelayWorkReportTransport.SUBMIT_PATH}"),
            openConnection = { url ->
                assertEquals("https", url.protocol)
                assertEquals("/workerReportSubmit/v1/work-reports", url.path)
                route
            },
            canStartRequest = session::isCurrent,
            token = "test.id.token",
            appProof = "test.app.proof",
        )
        runBlocking {
            ForegroundWorkReportDelivery(session, queue) { reportId, body, reservePost ->
                check(reservePost())
                transport.send(session.binding, reportId, body)
            }.deliverPending()
        }
        assertEquals("POST", route.requestMethod)
        assertEquals("Bearer test.id.token", route.getRequestProperty("Authorization"))
        assertEquals("test.app.proof", route.getRequestProperty("X-Firebase-AppCheck"))
        assertEquals(binding.cloudCompanyId, route.getRequestProperty("X-Eky-Expected-Company"))
        assertFalse(route.instanceFollowRedirects)
    }

    private fun session(scope: VerifiedDraftBinding = binding, canSubmit: Boolean = true) =
        VerifiedDeliverySession(scope, canSubmit) { true }

    private fun database() = Room.databaseBuilder(context, DraftDatabase::class.java, "foreground-pilot-test.db").build()

    private inline fun <T> DraftDatabase.useDatabase(block: (DraftDatabase) -> T): T =
        try {
            block(this)
        } finally {
            close()
        }

    private fun sha256(body: ByteArray): String =
        MessageDigest.getInstance("SHA-256").digest(body).joinToString("") { "%02x".format(it) }

    private fun receipt(id: UUID): ByteArray =
        """{"responseVersion":1,"source":{"environmentId":"${binding.environmentId}","cloudCompanyId":"${binding.cloudCompanyId}"},"reportId":"$id","receipt":{"submittedByUid":"${binding.uid}","cloudReceivedAt":"$RECEIVED_AT"}}"""
            .toByteArray()

    private class Submission(
        private val lostReceipt: Boolean = false,
        private val receipt: ByteArray = byteArrayOf(),
        private val beforeReceipt: () -> Unit = {},
    ) : HttpsURLConnection(URL("https://example.invalid")) {
        val sent = ByteArrayOutputStream()

        override fun getOutputStream() = sent
        override fun getResponseCode(): Int {
            if (lostReceipt) throw IOException("Synthetic response dropped after relay acceptance")
            return 200
        }
        override fun getInputStream() = ByteArrayInputStream(receipt).also { beforeReceipt() }
        override fun getHeaderFields() =
            mapOf("Cache-Control" to listOf("no-store"), "Content-Type" to listOf("application/json"))
        override fun getCipherSuite() = ""
        override fun getLocalCertificates(): Array<Certificate>? = null
        override fun getServerCertificates(): Array<Certificate> = emptyArray()
        override fun disconnect() = Unit
        override fun usingProxy() = false
        override fun connect() = Unit
    }

    private companion object {
        const val RECEIVED_AT = "2026-11-30T10:20:30.123456Z"
    }
}
