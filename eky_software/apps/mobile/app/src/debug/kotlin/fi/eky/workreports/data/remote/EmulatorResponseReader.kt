package fi.eky.workreports.data.remote

import fi.eky.workreports.application.VerifiedDraftBinding
import java.util.UUID

internal typealias InvalidEmulatorResponse = InvalidRelayResponse

internal object EmulatorResponseReader {
    fun binding(bytes: ByteArray, expectedUid: String): VerifiedDraftBinding {
        val access = RelayResponseReader.access(bytes, EmulatorWorkReportTransport.DEMO_PROJECT, expectedUid) {
            EmulatorWorkReportTransport.COMPANY_PATTERN.matches(it)
        }
        if (!access.canSubmit) throw InvalidEmulatorResponse()
        return access.binding
    }

    fun receipt(bytes: ByteArray, binding: VerifiedDraftBinding, reportId: UUID): String =
        RelayResponseReader.receipt(bytes, binding, reportId)

    fun errorCode(bytes: ByteArray): String? = RelayResponseReader.errorCode(bytes)
}
