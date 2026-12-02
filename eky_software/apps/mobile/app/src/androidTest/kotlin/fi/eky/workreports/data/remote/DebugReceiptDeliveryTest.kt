package fi.eky.workreports.data.remote

import androidx.room.Room
import androidx.test.platform.app.InstrumentationRegistry
import fi.eky.workreports.application.DeliveryAttemptResult
import fi.eky.workreports.application.DeliveryFailure
import fi.eky.workreports.application.DraftDeliveryState
import fi.eky.workreports.application.SubmitDraftResult
import fi.eky.workreports.application.VerifiedDraftBinding
import fi.eky.workreports.application.WorkReportDrafts
import fi.eky.workreports.application.WorkReportOutbox
import fi.eky.workreports.data.local.DraftDatabase
import fi.eky.workreports.data.local.OutboxClock
import fi.eky.workreports.data.local.OutboxClockReading
import fi.eky.workreports.data.local.RoomDraftStore
import fi.eky.workreports.data.local.RoomWorkReportQueue
import fi.eky.workreports.domain.DraftContent
import fi.eky.workreports.domain.DraftSite
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.UUID
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class DebugReceiptDeliveryTest {
    private val project = EmulatorWorkReportTransport.DEMO_PROJECT
    private val uid = "synthetic-emulator-worker"
    private val company = "synthetic-emulator-company"
    private val binding = VerifiedDraftBinding(project, project, uid, company)
    private val timestamp = "2026-11-25T10:20:30.123456Z"

    @Test
    fun nonJsonSeparatorsNeverReachReceivedAndTheSameFrozenReportCanRetry() {
        val malformed: List<(String) -> String> = listOf(
            { it.replace(",\"source\"", ";\"source\"") },
            { it.replace(",\"cloudCompanyId\"", ";\"cloudCompanyId\"") },
            { it.replace(",\"cloudReceivedAt\"", ";\"cloudReceivedAt\"") },
            { it.replace("\"responseVersion\":", "\"responseVersion\"=") },
            { it.replace("\"responseVersion\":", "\"responseVersion\"=>") },
            { it.replace("\"cloudReceivedAt\":", "\"cloudReceivedAt\"=") },
            { it.replace("\"cloudReceivedAt\":", "\"cloudReceivedAt\"=>") },
            { it.dropLast(1) + ",}" },
            { it.replace(",\"source\"", " \"source\"") },
        )
        malformed.forEach { transform -> ambiguousThenValid(200, transform) }
    }

    @Test
    fun otherSuccessfulStatusesRemainAmbiguousEvenWithAnOtherwiseValidReceipt() {
        for (status in listOf(201, 202, 204, 206, 299)) {
            ambiguousThenValid(status) { if (status == 204) "" else it }
        }
    }

    @Test
    fun strictGrammarAlsoCoversBindingAndErrorsWithoutChangingValidJsonStrings() {
        val access = """{"responseVersion":1,"source":{"environmentId":"$project","firebaseProjectId":"$project","cloudCompanyId":"$company"},"uid":"$uid","actions":["submitOwn","readOwn"]}"""
        for (text in listOf(
            access.replace(",\"source\"", ";\"source\""),
            access.replace("\"responseVersion\":", "\"responseVersion\"=>"),
            access.replace("\"submitOwn\",\"readOwn\"", "\"submitOwn\";\"readOwn\""),
            access.replace("\"submitOwn\",\"readOwn\"", "\"submitOwn\",\"readOwn\","),
        )) {
            assertThrows(InvalidEmulatorResponse::class.java) {
                EmulatorResponseReader.binding(text.toByteArray(Charsets.UTF_8), uid)
            }
        }
        val error = """{"responseVersion":1,"error":{"code":"rate_limited","message":"Wait; then = retry => safely."}}"""
        assertEquals("rate_limited", EmulatorResponseReader.errorCode(error.toByteArray(Charsets.UTF_8)))
        assertNull(EmulatorResponseReader.errorCode(error.replace(",\"error\"", ";\"error\"").toByteArray(Charsets.UTF_8)))
        assertNull(EmulatorResponseReader.errorCode(error.replace("\"code\":", "\"code\"=>").toByteArray(Charsets.UTF_8)))

        val id = UUID.randomUUID()
        val valid = receipt(id).replace("\"source\":", "\n\t\"source\" \r:\n")
            .replace("responseVersion", "responseVersi\\u006fn")
        assertEquals(timestamp, EmulatorResponseReader.receipt(valid.toByteArray(Charsets.UTF_8), binding, id))
    }

    @Test
    fun signInAndUnavailableAccountAreDistinctDeliveryFailures() {
        val codes = mapOf(
            "unauthorized" to DeliveryFailure.AUTHENTICATION,
            "session_revoked" to DeliveryFailure.AUTHENTICATION,
            "user_disabled" to DeliveryFailure.ACCOUNT_UNAVAILABLE,
            "user_unavailable" to DeliveryFailure.ACCOUNT_UNAVAILABLE,
            "unknown_code" to DeliveryFailure.UNEXPECTED_RESPONSE,
        )
        for ((code, reason) in codes) {
            val response = """{"responseVersion":1,"error":{"code":"$code","message":"Synthetic test"}}"""
            val transport = EmulatorWorkReportTransport(uid, "synthetic-token", "A".repeat(43), openConnection = { url ->
                FakeResponseConnection(url, 401, response.toByteArray(Charsets.UTF_8))
            })
            assertEquals(
                DeliveryAttemptResult.ActionRequired(reason),
                transport.send(binding, UUID.randomUUID(), byteArrayOf(1)),
            )
        }
    }

    private fun ambiguousThenValid(status: Int, transform: (String) -> String) {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val database = Room.inMemoryDatabaseBuilder(context, DraftDatabase::class.java).build()
        try {
            var elapsed = 0L
            val store = RoomWorkReportQueue(database, OutboxClock { OutboxClockReading("test", elapsed) })
            val drafts = WorkReportDrafts(binding, RoomDraftStore(database))
            val outbox = WorkReportOutbox(binding, store)
            val created = drafts.create()
            val content = DraftContent(
                title = "Synthetic receipt check",
                site = DraftSite(name = "Synthetic site", address = "Synthetic address"),
                officeMessage = "Synthetic office message.",
            )
            val draft = checkNotNull(drafts.save(created.reportId, created.revision, content))
            val locked = outbox.queue(draft) as SubmitDraftResult.Locked
            val frozen = checkNotNull(store.read(binding, draft.reportId)).body.copyOf()
            val valid = receipt(draft.reportId)
            val responses = ArrayDeque(listOf(
                status to transform(valid).toByteArray(Charsets.UTF_8),
                200 to valid.toByteArray(Charsets.UTF_8),
            ))
            val connections = mutableListOf<FakeResponseConnection>()
            val transport = EmulatorWorkReportTransport(uid, "synthetic-token", "A".repeat(43), openConnection = { url ->
                assertEquals("http", url.protocol)
                assertEquals("127.0.0.1", url.host)
                assertEquals(15001, url.port)
                assertEquals("/$project/us-central1/authorizationProbe/v1/work-reports", url.path)
                val (code, body) = responses.removeFirst()
                FakeResponseConnection(url, code, body).also { connections.add(it) }
            })

            val pending = checkNotNull(outbox.deliver(draft.reportId, transport))
            assertEquals(locked.queueId, pending.queueId)
            assertEquals(draft.reportId, pending.reportId)
            assertEquals(DraftDeliveryState.RETRY_WAIT, pending.state)
            assertEquals(1, pending.attempts)
            assertNull(pending.cloudReceivedAt)
            assertNull(pending.failure)
            assertTrue(checkNotNull(database.outbox().find(draft.reportId.toString())?.nextAttemptAt) > 0)
            assertArrayEquals(frozen, pending.body)
            assertNull(database.outbox().find(draft.reportId.toString())?.cloudReceivedAt)
            assertEquals(DraftDeliveryState.RETRY_WAIT, drafts.open(draft.reportId)?.deliveryState)
            assertEquals(DraftDeliveryState.RETRY_WAIT, drafts.list().single().deliveryState)
            assertNull(drafts.save(draft.reportId, draft.revision, content.copy(title = "Blocked edit")))
            assertEquals(1, connections.size)
            outbox.deliver(draft.reportId, transport)
            assertEquals(1, connections.size)

            elapsed += 30_000
            val received = checkNotNull(outbox.deliver(draft.reportId, transport))
            assertEquals(locked.queueId, received.queueId)
            assertEquals(draft.reportId, received.reportId)
            assertEquals(DraftDeliveryState.RECEIVED, received.state)
            assertEquals(2, received.attempts)
            assertEquals(timestamp, received.cloudReceivedAt)
            assertArrayEquals(frozen, received.body)
            assertEquals(timestamp, database.outbox().find(draft.reportId.toString())?.cloudReceivedAt)
            assertEquals(DraftDeliveryState.RECEIVED, drafts.open(draft.reportId)?.deliveryState)
            assertEquals(DraftDeliveryState.RECEIVED, drafts.list().single().deliveryState)
            assertEquals(2, connections.size)
            for (connection in connections) {
                assertEquals("POST", connection.requestMethod)
                assertEquals(company, connection.getRequestProperty("X-Eky-Expected-Company"))
                assertTrue(!connection.instanceFollowRedirects)
                assertArrayEquals(frozen, connection.sent.toByteArray())
                assertTrue(connection.disconnected)
            }
            assertTrue(responses.isEmpty())
        } finally {
            database.close()
        }
    }

    private fun receipt(reportId: UUID): String =
        """{"responseVersion":1,"source":{"environmentId":"$project","cloudCompanyId":"$company"},"reportId":"$reportId","receipt":{"submittedByUid":"$uid","cloudReceivedAt":"$timestamp"}}"""

    private class FakeResponseConnection(url: URL, private val status: Int, private val body: ByteArray) :
        HttpURLConnection(url) {
        val sent = ByteArrayOutputStream()
        var disconnected = false
        private val responseHeaders = mapOf(
            "Content-Type" to listOf("application/json; charset=utf-8"),
            "Cache-Control" to listOf("no-store"),
            "Content-Length" to listOf(body.size.toString()),
        )

        override fun connect() = Unit
        override fun disconnect() { disconnected = true }
        override fun usingProxy(): Boolean = false
        override fun getResponseCode(): Int = status
        override fun getInputStream() = ByteArrayInputStream(body)
        override fun getErrorStream() = ByteArrayInputStream(body)
        override fun getOutputStream() = sent
        override fun getHeaderFields(): Map<String, List<String>> = responseHeaders
        override fun getHeaderField(name: String?): String? = responseHeaders.entries
            .singleOrNull { it.key.equals(name, ignoreCase = true) }?.value?.single()
    }
}
