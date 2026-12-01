package fi.eky.workreports.data.remote

import android.util.JsonReader
import android.util.JsonToken
import fi.eky.workreports.application.VerifiedDraftBinding
import java.io.StringReader
import java.nio.ByteBuffer
import java.nio.charset.CodingErrorAction
import java.time.LocalDateTime
import java.time.format.DateTimeFormatter
import java.time.format.ResolverStyle
import java.util.UUID

internal data class VerifiedReportAccess(val binding: VerifiedDraftBinding, val canSubmit: Boolean)

internal class InvalidRelayResponse : Exception("Invalid work report relay response.")

/** Closed access, receipt and error envelopes; no arbitrary JSON object model. */
internal object RelayResponseReader {
    fun access(
        bytes: ByteArray,
        expectedProject: String,
        expectedUid: String,
        acceptsCompany: (String) -> Boolean,
    ): VerifiedReportAccess = read(bytes, 4096) { reader ->
        var environment: String? = null
        var project: String? = null
        var company: String? = null
        var uid: String? = null
        var actions = emptySet<String>()
        fields(reader, setOf("responseVersion", "source", "uid", "actions")) { name ->
            when (name) {
                "responseVersion" -> version(reader)
                "source" -> fields(reader, setOf("environmentId", "firebaseProjectId", "cloudCompanyId")) {
                    when (it) {
                        "environmentId" -> environment = string(reader)
                        "firebaseProjectId" -> project = string(reader)
                        "cloudCompanyId" -> company = string(reader)
                    }
                }
                "uid" -> uid = string(reader)
                "actions" -> {
                    if (reader.peek() != JsonToken.BEGIN_ARRAY) invalid()
                    reader.beginArray()
                    val found = mutableSetOf<String>()
                    while (reader.hasNext()) {
                        val action = string(reader)
                        if (action !in setOf("submitOwn", "readOwn") || !found.add(action)) invalid()
                    }
                    reader.endArray()
                    actions = found
                }
            }
        }
        val confirmedCompany = company ?: invalid()
        if (environment != expectedProject || project != expectedProject ||
            uid != expectedUid || expectedUid.isBlank() || actions.isEmpty() || !acceptsCompany(confirmedCompany)) invalid()
        VerifiedReportAccess(
            VerifiedDraftBinding(expectedProject, expectedProject, expectedUid, confirmedCompany),
            canSubmit = "submitOwn" in actions,
        )
    }

    fun receipt(bytes: ByteArray, binding: VerifiedDraftBinding, reportId: UUID): String = read(bytes, 4096) { reader ->
        var environment: String? = null
        var company: String? = null
        var id: String? = null
        var uid: String? = null
        var received: String? = null
        fields(reader, setOf("responseVersion", "source", "reportId", "receipt")) { name ->
            when (name) {
                "responseVersion" -> version(reader)
                "source" -> fields(reader, setOf("environmentId", "cloudCompanyId")) {
                    when (it) {
                        "environmentId" -> environment = string(reader)
                        "cloudCompanyId" -> company = string(reader)
                    }
                }
                "reportId" -> id = string(reader)
                "receipt" -> fields(reader, setOf("submittedByUid", "cloudReceivedAt")) {
                    when (it) {
                        "submittedByUid" -> uid = string(reader)
                        "cloudReceivedAt" -> received = string(reader)
                    }
                }
            }
        }
        if (environment != binding.environmentId || company != binding.cloudCompanyId ||
            uid != binding.uid || id != reportId.toString()) invalid()
        val timestamp = received ?: invalid()
        if (!UTC_MICROSECOND.matches(timestamp) || timestamp.startsWith("0000-")) invalid()
        try {
            LocalDateTime.parse(timestamp, UTC_FORMAT)
        } catch (_: java.time.DateTimeException) {
            invalid()
        }
        timestamp
    }

    fun errorCode(bytes: ByteArray): String? = try {
        read(bytes, 8192) { reader ->
            var code: String? = null
            fields(reader, setOf("responseVersion", "error")) { name ->
                when (name) {
                    "responseVersion" -> version(reader)
                    "error" -> fields(reader, setOf("code", "message")) {
                        when (it) {
                            "code" -> code = string(reader).also { value ->
                                if (!value.matches(Regex("[a-z_]{1,64}"))) invalid()
                            }
                            "message" -> if (string(reader).length > 4096) invalid()
                        }
                    }
                }
            }
            code
        }
    } catch (_: InvalidRelayResponse) {
        null
    }

    private fun <T> read(bytes: ByteArray, limit: Int, block: (JsonReader) -> T): T {
        if (bytes.isEmpty() || bytes.size > limit) invalid()
        try {
            val text = Charsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT)
                .onUnmappableCharacter(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(bytes)).toString()
            if (text.startsWith('\uFEFF')) invalid()
            StrictJsonSyntax(text).check()
            return JsonReader(StringReader(text)).use { reader ->
                reader.isLenient = false
                val result = block(reader)
                if (reader.peek() != JsonToken.END_DOCUMENT) invalid()
                result
            }
        } catch (_: java.io.IOException) {
            invalid()
        } catch (_: IllegalStateException) {
            invalid()
        } catch (_: IllegalArgumentException) {
            invalid()
        }
    }

    private fun fields(reader: JsonReader, allowed: Set<String>, value: (String) -> Unit) {
        if (reader.peek() != JsonToken.BEGIN_OBJECT) invalid()
        reader.beginObject()
        val seen = mutableSetOf<String>()
        while (reader.hasNext()) {
            val name = reader.nextName()
            if (name !in allowed || !seen.add(name)) invalid()
            value(name)
        }
        reader.endObject()
        if (seen != allowed) invalid()
    }

    private fun version(reader: JsonReader) {
        if (reader.peek() != JsonToken.NUMBER || reader.nextString() != "1") invalid()
    }

    private fun string(reader: JsonReader): String {
        if (reader.peek() != JsonToken.STRING) invalid()
        return reader.nextString().also { value ->
            var index = 0
            while (index < value.length) {
                val ch = value[index++]
                if (ch.isHighSurrogate()) {
                    if (index >= value.length || !value[index++].isLowSurrogate()) invalid()
                } else if (ch.isLowSurrogate()) invalid()
            }
        }
    }

    // Platform JsonReader versions can accept non-JSON separators even with
    // leniency disabled. Validate the bounded wire grammar before reading fields.
    private class StrictJsonSyntax(private val text: String) {
        private var index = 0

        fun check() {
            value(0)
            whitespace()
            if (index != text.length) invalid()
        }

        private fun value(depth: Int) {
            whitespace()
            when (peek()) {
                '{' -> {
                    if (depth >= MAX_JSON_DEPTH) invalid()
                    index++
                    whitespace()
                    if (take('}')) return
                    while (true) {
                        quoted()
                        whitespace()
                        require(':')
                        value(depth + 1)
                        whitespace()
                        if (take('}')) return
                        require(',')
                        whitespace()
                    }
                }
                '[' -> {
                    if (depth >= MAX_JSON_DEPTH) invalid()
                    index++
                    whitespace()
                    if (take(']')) return
                    while (true) {
                        value(depth + 1)
                        whitespace()
                        if (take(']')) return
                        require(',')
                    }
                }
                '"' -> quoted()
                't' -> literal("true")
                'f' -> literal("false")
                'n' -> literal("null")
                '-', in '0'..'9' -> number()
                else -> invalid()
            }
        }

        private fun quoted() {
            require('"')
            while (index < text.length) {
                when (val ch = text[index++]) {
                    '"' -> return
                    '\\' -> when (peek()) {
                        '"', '\\', '/', 'b', 'f', 'n', 'r', 't' -> index++
                        'u' -> {
                            index++
                            repeat(4) {
                                if (peek() !in "0123456789abcdefABCDEF") invalid()
                                index++
                            }
                        }
                        else -> invalid()
                    }
                    else -> if (ch < ' ') invalid()
                }
            }
            invalid()
        }

        private fun number() {
            take('-')
            if (!take('0')) digits()
            if (take('.')) digits()
            if (take('e') || take('E')) {
                if (!take('+')) take('-')
                digits()
            }
        }

        private fun digits() {
            val start = index
            while (peek() in '0'..'9') index++
            if (index == start) invalid()
        }

        private fun literal(value: String) {
            if (!text.startsWith(value, index)) invalid()
            index += value.length
        }

        private fun whitespace() {
            while (peek() in " \t\r\n") index++
        }

        private fun require(ch: Char) {
            if (!take(ch)) invalid()
        }

        private fun take(ch: Char): Boolean =
            (peek() == ch).also { if (it) index++ }

        private fun peek(): Char = text.getOrNull(index) ?: '\u0000'
    }

    private fun invalid(): Nothing = throw InvalidRelayResponse()
    private const val MAX_JSON_DEPTH = 16
    private val UTC_MICROSECOND = Regex("[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\\.[0-9]{6}Z")
    private val UTC_FORMAT = DateTimeFormatter.ofPattern("uuuu-MM-dd'T'HH:mm:ss.SSSSSS'Z'")
        .withResolverStyle(ResolverStyle.STRICT)
}
