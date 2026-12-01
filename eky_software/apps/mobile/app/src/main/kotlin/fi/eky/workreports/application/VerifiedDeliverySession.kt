package fi.eky.workreports.application

internal class VerifiedDeliverySession(
    val binding: VerifiedDraftBinding,
    val canSubmit: Boolean,
    private val accountIsCurrent: () -> Boolean,
) : DeliverySessionGuard {
    private val lock = Any()
    private var active = true

    override fun <T> whenCurrent(action: () -> T): T? = synchronized(lock) {
        if (active && accountIsCurrent()) action() else null
    }

    fun isCurrent(): Boolean = whenCurrent { true } == true

    fun close() {
        synchronized(lock) { active = false }
    }
}
