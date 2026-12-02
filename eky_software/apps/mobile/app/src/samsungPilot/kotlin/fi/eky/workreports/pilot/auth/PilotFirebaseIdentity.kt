package fi.eky.workreports.pilot.auth

import android.app.Activity
import android.content.Context
import androidx.credentials.ClearCredentialStateRequest
import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.GetCredentialException
import androidx.credentials.exceptions.NoCredentialException
import com.google.android.gms.tasks.Task
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import com.google.android.libraries.identity.googleid.GoogleIdTokenParsingException
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseNetworkException
import com.google.firebase.FirebaseOptions
import com.google.firebase.appcheck.FirebaseAppCheck
import com.google.firebase.appcheck.playintegrity.PlayIntegrityAppCheckProviderFactory
import com.google.firebase.auth.AuthCredential
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.auth.GoogleAuthProvider
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.suspendCancellableCoroutine

internal enum class SignInResult {
    SIGNED_IN, CANCELLED, NO_GOOGLE_ACCOUNT, GOOGLE_CREDENTIAL_FAILED, NETWORK_FAILED, FAILED,
}

internal enum class SignOutResult { SIGNED_OUT, CREDENTIAL_STATE_NOT_CLEARED, FAILED }

internal sealed interface GoogleAccountSelection {
    class Selected(val credential: AuthCredential) : GoogleAccountSelection
    class Unavailable(val reason: SignInResult) : GoogleAccountSelection
}

internal class PilotRequestProof(
    val uid: String,
    val idToken: String,
    val appCheck: String,
    val isCurrent: () -> Boolean,
)

internal interface PilotIdentity {
    val hasSession: Boolean
    fun isCurrent(uid: String): Boolean
    fun observeSession(onChanged: (String?) -> Unit): () -> Unit
    suspend fun selectGoogleAccount(activity: Activity): GoogleAccountSelection
    suspend fun signIn(credential: AuthCredential): SignInResult
    suspend fun signOut(): SignOutResult
    suspend fun requestAppCheck(): Boolean
    suspend fun requestProof(refreshIdToken: Boolean, refreshAppCheck: Boolean): PilotRequestProof?
}

internal class PilotFirebaseIdentity(
    context: Context,
    private val config: PilotFirebaseConfig,
) : PilotIdentity {
    private val credentials = CredentialManager.create(context)
    private val firebaseApp = FirebaseApp.getApps(context).firstOrNull { it.name == PILOT_APP_NAME }
        ?: FirebaseApp.initializeApp(
            context,
            FirebaseOptions.Builder()
                .setApplicationId(config.appId)
                .setApiKey(config.apiKey)
                .setProjectId(config.projectId)
                .setGcmSenderId(config.projectNumber)
                .build(),
            PILOT_APP_NAME,
        )
    private val appCheck = FirebaseAppCheck.getInstance(firebaseApp).apply {
        installAppCheckProviderFactory(PlayIntegrityAppCheckProviderFactory.getInstance(), false)
    }
    private val auth = FirebaseAuth.getInstance(firebaseApp)

    override val hasSession: Boolean
        get() = auth.currentUser != null

    override fun isCurrent(uid: String): Boolean = auth.currentUser?.uid == uid

    override fun observeSession(onChanged: (String?) -> Unit): () -> Unit {
        val listener = FirebaseAuth.AuthStateListener { onChanged(it.currentUser?.uid) }
        auth.addAuthStateListener(listener)
        return { auth.removeAuthStateListener(listener) }
    }

    override suspend fun selectGoogleAccount(activity: Activity): GoogleAccountSelection = try {
        val option = GetSignInWithGoogleOption.Builder(config.webClientId).build()
        val request = GetCredentialRequest.Builder().addCredentialOption(option).build()
        val credential = credentials.getCredential(context = activity, request = request).credential
        if (credential is CustomCredential &&
            credential.type == GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL
        ) {
            val googleToken = GoogleIdTokenCredential.createFrom(credential.data).idToken
            GoogleAccountSelection.Selected(GoogleAuthProvider.getCredential(googleToken, null))
        } else {
            GoogleAccountSelection.Unavailable(SignInResult.GOOGLE_CREDENTIAL_FAILED)
        }
    } catch (error: CancellationException) {
        throw error
    } catch (_: GetCredentialCancellationException) {
        GoogleAccountSelection.Unavailable(SignInResult.CANCELLED)
    } catch (_: NoCredentialException) {
        GoogleAccountSelection.Unavailable(SignInResult.NO_GOOGLE_ACCOUNT)
    } catch (_: GetCredentialException) {
        GoogleAccountSelection.Unavailable(SignInResult.GOOGLE_CREDENTIAL_FAILED)
    } catch (_: GoogleIdTokenParsingException) {
        GoogleAccountSelection.Unavailable(SignInResult.GOOGLE_CREDENTIAL_FAILED)
    } catch (_: Exception) {
        GoogleAccountSelection.Unavailable(SignInResult.GOOGLE_CREDENTIAL_FAILED)
    }

    override suspend fun signIn(credential: AuthCredential): SignInResult = try {
        val result = auth.signInWithCredential(credential).awaitResult()
        if (result.user != null) SignInResult.SIGNED_IN else SignInResult.FAILED
    } catch (error: CancellationException) {
        throw error
    } catch (_: FirebaseNetworkException) {
        SignInResult.NETWORK_FAILED
    } catch (_: Exception) {
        SignInResult.FAILED
    }

    override suspend fun signOut(): SignOutResult {
        try {
            auth.signOut()
        } catch (_: RuntimeException) {
            return SignOutResult.FAILED
        }
        return try {
            credentials.clearCredentialState(ClearCredentialStateRequest())
            SignOutResult.SIGNED_OUT
        } catch (error: CancellationException) {
            throw error
        } catch (_: Exception) {
            SignOutResult.CREDENTIAL_STATE_NOT_CLEARED
        }
    }

    override suspend fun requestAppCheck(): Boolean = try {
        val token = appCheck.getAppCheckToken(true).awaitResult()
        token.token.isNotBlank() && token.expireTimeMillis > System.currentTimeMillis()
    } catch (error: CancellationException) {
        throw error
    } catch (_: Exception) {
        false
    }

    override suspend fun requestProof(refreshIdToken: Boolean, refreshAppCheck: Boolean): PilotRequestProof? {
        val user = auth.currentUser ?: return null
        return try {
            val idToken = user.getIdToken(refreshIdToken).awaitResult().token ?: return null
            val proof = appCheck.getAppCheckToken(refreshAppCheck).awaitResult()
            if (auth.currentUser !== user || proof.expireTimeMillis <= System.currentTimeMillis()) return null
            PilotRequestProof(user.uid, idToken, proof.token) {
                auth.currentUser === user && proof.expireTimeMillis > System.currentTimeMillis()
            }
        } catch (error: CancellationException) {
            throw error
        } catch (_: Exception) {
            null
        }
    }

    private companion object {
        const val PILOT_APP_NAME = "eky-samsung-pilot"
    }
}

private suspend fun <T> Task<T>.awaitResult(): T = suspendCancellableCoroutine { continuation ->
    addOnCompleteListener { completed ->
        if (completed.isSuccessful) {
            continuation.resume(completed.result)
        } else {
            continuation.resumeWithException(completed.exception ?: IllegalStateException())
        }
    }
}
