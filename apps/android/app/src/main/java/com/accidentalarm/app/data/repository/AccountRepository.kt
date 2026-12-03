package com.accidentalarm.app.data.repository

import android.content.Context
import com.accidentalarm.app.data.api.AccidentApiService
import com.accidentalarm.app.data.api.ApiClient
import com.accidentalarm.app.data.local.SessionStorage
import com.accidentalarm.app.data.model.*
import com.google.gson.JsonParser
import retrofit2.Response

/**
 * Registration, sign-in, profile and emergency contacts. Every successful change to
 * contacts is mirrored into [SessionStorage] so crash alerts can text them offline.
 */
class AccountRepository(
    context: Context,
    private val api: AccidentApiService = ApiClient.service,
    val session: SessionStorage = SessionStorage(context)
) {

    suspend fun register(fullName: String, email: String, phone: String, password: String): Result<UserProfile> =
        runCatching {
            val res = api.register(RegisterRequest(fullName.trim(), email.trim(), normalizePhone(phone), password))
            onSignedIn(res.unwrap())
        }

    suspend fun login(email: String, password: String): Result<UserProfile> = runCatching {
        val res = api.login(LoginRequest(email.trim(), password))
        onSignedIn(res.unwrap())
    }

    private suspend fun onSignedIn(result: LoginResponse): UserProfile {
        session.saveSession(result.token, result.user)
        refreshContacts()
        return result.user
    }

    fun signOut() {
        session.clear()
    }

    suspend fun updateProfile(fullName: String, phone: String): Result<UserProfile> = runCatching {
        val profile = api.updateProfile(UpdateProfileRequest(fullName.trim(), normalizePhone(phone))).unwrap()
        session.saveProfile(profile)
        profile
    }

    /** Fetches contacts from the server and refreshes the offline cache. Falls back to the cache. */
    suspend fun refreshContacts(): List<EmergencyContact> {
        val remote = runCatching { api.getContacts().unwrap() }.getOrNull()
        if (remote != null) session.saveContacts(remote)
        return remote ?: session.contacts
    }

    suspend fun addContact(name: String, phone: String, relationship: String?): Result<EmergencyContact> = runCatching {
        val created = api.addContact(
            UpsertContactRequest(name.trim(), normalizePhone(phone), relationship?.trim()?.ifBlank { null })
        ).unwrap()
        session.saveContacts(session.contacts + created)
        created
    }

    suspend fun deleteContact(id: String): Result<Unit> = runCatching {
        val res = api.deleteContact(id)
        if (!res.isSuccessful && res.code() != 404) throw ApiException(res.code(), errorMessage(res))
        session.saveContacts(session.contacts.filterNot { it.id == id })
    }

    companion object {
        /** Removes spaces and dashes so "+234 801-234-5678" becomes "+2348012345678". */
        fun normalizePhone(phone: String): String = phone.trim().replace(Regex("[\\s-]"), "")

        fun isValidPhone(phone: String): Boolean = Regex("^\\+?[1-9]\\d{6,14}$").matches(normalizePhone(phone))
    }
}

/** Returns the `data` payload or throws an [ApiException] carrying the server's message. */
internal fun <T> Response<ApiResponse<T>>.unwrap(): T {
    val body = body()
    if (isSuccessful && body != null) return body.data
    throw ApiException(code(), errorMessage(this))
}

internal fun errorMessage(res: Response<*>): String {
    val raw = runCatching { res.errorBody()?.string() }.getOrNull()
    val message = raw?.let {
        runCatching {
            JsonParser.parseString(it).asJsonObject.getAsJsonObject("error").get("message").asString
        }.getOrNull()
    }
    return message ?: when (res.code()) {
        401 -> "Incorrect email or password."
        409 -> "An account with this email already exists."
        else -> "Request failed (HTTP ${res.code()})."
    }
}
