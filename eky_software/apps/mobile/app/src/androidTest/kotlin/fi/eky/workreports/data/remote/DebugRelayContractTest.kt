package fi.eky.workreports.data.remote

import fi.eky.workreports.application.VerifiedDraftBinding
import java.util.UUID
import org.junit.Assert.assertEquals
import org.junit.Assert.fail
import org.junit.Test

class DebugRelayContractTest {
    private val uid = "synthetic-emulator-worker"
    private val company = "synthetic-emulator-company"
    private val project = "demo-eky-work-reports"
    private val id = UUID.fromString("4160b67e-709b-4616-a752-c9959077301a")
    private val binding = VerifiedDraftBinding(project, project, uid, company)
    private val timestamp = "2026-11-25T10:20:30.123456Z"
    private val receipt = """{"responseVersion":1,"source":{"environmentId":"$project","cloudCompanyId":"$company"},"reportId":"$id","receipt":{"submittedByUid":"$uid","cloudReceivedAt":"$timestamp"}}"""
    private val access = """{"responseVersion":1,"source":{"environmentId":"$project","firebaseProjectId":"$project","cloudCompanyId":"$company"},"uid":"$uid","actions":["submitOwn","readOwn"]}"""

    @Test fun acceptsOnlyTheOriginalReceiptAndExactMicrosecondTimestamp() {
        assertEquals(timestamp, EmulatorResponseReader.receipt(receipt.toByteArray(), binding, id))
        val rejected = listOf(
            receipt.replace(uid, "another-worker"),
            receipt.replace(company, "another-company"),
            receipt.replace(project, "another-environment"),
            receipt.replace(id.toString(), "5160b67e-709b-4616-a752-c9959077301a"),
            receipt.replace(timestamp, "2026-02-30T10:20:30.123456Z"),
            receipt.replace(timestamp, "0000-11-25T10:20:30.123456Z"),
            receipt.replace(timestamp, "2026-11-25T10:20:30.123Z"),
            receipt.replace(timestamp, "2026-11-25T10:20:60.123456Z"),
            receipt.replace("\"responseVersion\":1", "\"responseVersion\":1e0"),
            receipt.replace("\"responseVersion\":1", "\"responseVersion\":\"1\""),
            receipt.replace("\"responseVersion\":1", "\"responseVersion\":1,\"responseVersion\":1"),
            receipt.replace("\"responseVersion\":1", "\"responseVersion\":1,\"responseVersi\\u006fn\":1"),
            receipt.replace("\"responseVersion\":1", "\"responseVersion\":1,\"extra\":true"),
            receipt.replace(uid, "\\ud800"),
            receipt.replace(uid, "worker\\q"),
            "$receipt {}",
            "{\"receipt\":".repeat(17) + "null" + "}".repeat(17),
        )
        rejected.forEach { text -> rejects { EmulatorResponseReader.receipt(text.toByteArray(), binding, id) } }
        rejects { EmulatorResponseReader.receipt(byteArrayOf(0xc3.toByte(), 0x28), binding, id) }
        rejects { EmulatorResponseReader.receipt((receipt + " ".repeat(4096)).toByteArray(), binding, id) }
    }

    @Test fun accessRequiresTheGuardedProjectIdentityAndSubmitPermission() {
        assertEquals(binding, EmulatorResponseReader.binding(access.toByteArray(), uid))
        listOf(
            access.replace("[\"submitOwn\",\"readOwn\"]", "[\"readOwn\"]"),
            access.replace("\"submitOwn\",\"readOwn\"", "\"submitOwn\",\"submitOwn\""),
            access.replace("\"readOwn\"", "\"readCompany\""),
            access.replace(uid, "another-worker"),
            access.replace("\"firebaseProjectId\":\"$project\"", "\"firebaseProjectId\":\"another-project\""),
            access.replace(company, "bad/company"),
        ).forEach { text -> rejects { EmulatorResponseReader.binding(text.toByteArray(), uid) } }
    }

    @Test fun invalidErrorEnvelopesNeverGrantAReasonSpecificRecovery() {
        val error = """{"responseVersion":1,"error":{"code":"app_check_invalid","message":"Application verification failed."}}"""
        assertEquals("app_check_invalid", EmulatorResponseReader.errorCode(error.toByteArray()))
        assertEquals(null, EmulatorResponseReader.errorCode(error.replace("\"code\":", "\"extra\":1,\"code\":").toByteArray()))
        assertEquals(null, EmulatorResponseReader.errorCode(error.replace("\"responseVersion\":1", "\"responseVersion\":1.0").toByteArray()))
    }

    private fun rejects(block: () -> Unit) {
        try {
            block()
            fail("A malformed or mismatched emulator response was accepted.")
        } catch (_: InvalidEmulatorResponse) {
            // Expected: raw payloads are deliberately absent from failures.
        }
    }
}
