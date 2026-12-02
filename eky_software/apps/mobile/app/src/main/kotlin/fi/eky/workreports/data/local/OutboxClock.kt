package fi.eky.workreports.data.local

import android.content.Context
import android.os.SystemClock
import android.provider.Settings
import java.util.UUID

internal data class OutboxClockReading(val epoch: String, val elapsedMillis: Long)

internal fun interface OutboxClock {
    fun read(): OutboxClockReading

    companion object {
        private val processEpoch by lazy { "process:${UUID.randomUUID()}" }

        fun android(context: Context): OutboxClock {
            val bootCount = try {
                Settings.Global.getInt(context.contentResolver, Settings.Global.BOOT_COUNT, -1)
            } catch (_: SecurityException) {
                -1
            }
            val epoch = if (bootCount >= 0) "boot:$bootCount" else processEpoch
            return OutboxClock { OutboxClockReading(epoch, SystemClock.elapsedRealtime()) }
        }
    }
}
