package com.accidentalarm.app.data.local

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import com.accidentalarm.app.data.model.EmergencyContact
import com.accidentalarm.app.data.model.UserProfile
import com.google.gson.Gson
import com.google.gson.reflect.TypeToken

/**
 * Signed-in session, profile and a cached copy of the user's emergency contacts.
 *
 * Contacts are cached on the device so the crash alert can text them even when the phone
 * has no mobile data at the moment of the accident.
 */
class SessionStorage(context: Context) {

    private val prefs: SharedPreferences = openPrefs(context.applicationContext)
    private val gson = Gson()

    val token: String? get() = prefs.getString(KEY_TOKEN, null)

    val isSignedIn: Boolean get() = token != null

    val profile: UserProfile?
        get() = prefs.getString(KEY_PROFILE, null)?.let {
            runCatching { gson.fromJson(it, UserProfile::class.java) }.getOrNull()
        }

    val contacts: List<EmergencyContact>
        get() = prefs.getString(KEY_CONTACTS, null)?.let {
            runCatching {
                gson.fromJson<List<EmergencyContact>>(it, object : TypeToken<List<EmergencyContact>>() {}.type)
            }.getOrNull()
        } ?: emptyList()

    var drivingModeEnabled: Boolean
        get() = prefs.getBoolean(KEY_DRIVING_MODE, false)
        set(value) = prefs.edit().putBoolean(KEY_DRIVING_MODE, value).apply()

    fun saveSession(token: String, profile: UserProfile) {
        prefs.edit()
            .putString(KEY_TOKEN, token)
            .putString(KEY_PROFILE, gson.toJson(profile))
            .apply()
    }

    fun saveProfile(profile: UserProfile) {
        prefs.edit().putString(KEY_PROFILE, gson.toJson(profile)).apply()
    }

    fun saveContacts(contacts: List<EmergencyContact>) {
        prefs.edit().putString(KEY_CONTACTS, gson.toJson(contacts)).apply()
    }

    fun clear() {
        prefs.edit().clear().apply()
    }

    companion object {
        private const val FILE = "accident_alarm_session"
        private const val KEY_TOKEN = "token"
        private const val KEY_PROFILE = "profile"
        private const val KEY_CONTACTS = "contacts"
        private const val KEY_DRIVING_MODE = "driving_mode"

        private fun openPrefs(context: Context): SharedPreferences = try {
            val masterKey = MasterKey.Builder(context)
                .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
                .build()
            EncryptedSharedPreferences.create(
                context,
                FILE,
                masterKey,
                EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
            )
        } catch (e: Exception) {
            // Some devices have a broken keystore; fall back so the safety feature still works.
            context.getSharedPreferences("${FILE}_plain", Context.MODE_PRIVATE)
        }
    }
}
