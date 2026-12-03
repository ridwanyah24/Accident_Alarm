package com.accidentalarm.app.data.api

import com.accidentalarm.app.data.model.*
import com.accidentalarm.app.BuildConfig
import okhttp3.OkHttpClient
import okhttp3.logging.HttpLoggingInterceptor
import retrofit2.Response
import retrofit2.Retrofit
import retrofit2.converter.gson.GsonConverterFactory
import retrofit2.http.*
import java.util.concurrent.TimeUnit

interface AccidentApiService {

    @GET("config/public")
    suspend fun getPublicConfig(): Response<ApiResponse<PublicEmergencyConfig>>

    @POST("incidents")
    suspend fun submitIncident(
        @Header("Idempotency-Key") idempotencyKey: String,
        @Body request: CreateIncidentRequest
    ): Response<ApiResponse<IncidentCreationResult>>

    @GET("incidents/mine")
    suspend fun getMyReports(): Response<ApiResponse<List<IncidentPublicResponse>>>

    @GET("incidents/{id}/status")
    suspend fun getIncidentStatus(
        @Path("id") id: String,
        @Header("X-Guest-Token") guestToken: String?
    ): Response<ApiResponse<IncidentPublicResponse>>

    /** Records a crash alert the user cancelled during the countdown. */
    @POST("incidents/false-alarms")
    suspend fun reportFalseAlarm(
        @Body request: FalseAlarmRequest
    ): Response<ApiResponse<IncidentCreationResult>>

    // ── Account ──────────────────────────────────────────────────────────────

    @POST("auth/register")
    suspend fun register(@Body request: RegisterRequest): Response<ApiResponse<LoginResponse>>

    @POST("auth/login")
    suspend fun login(@Body request: LoginRequest): Response<ApiResponse<LoginResponse>>

    @GET("auth/me")
    suspend fun me(): Response<ApiResponse<UserProfile>>

    @PATCH("me/profile")
    suspend fun updateProfile(@Body request: UpdateProfileRequest): Response<ApiResponse<UserProfile>>

    @GET("me/contacts")
    suspend fun getContacts(): Response<ApiResponse<List<EmergencyContact>>>

    @POST("me/contacts")
    suspend fun addContact(@Body request: UpsertContactRequest): Response<ApiResponse<EmergencyContact>>

    @PATCH("me/contacts/{id}")
    suspend fun updateContact(
        @Path("id") id: String,
        @Body request: UpsertContactRequest
    ): Response<ApiResponse<EmergencyContact>>

    @DELETE("me/contacts/{id}")
    suspend fun deleteContact(@Path("id") id: String): Response<Unit>
}

object ApiClient {
    private var baseUrl: String = BuildConfig.API_BASE_URL

    fun setCustomBaseUrl(url: String) {
        var normalized = url.trim()
        if (!normalized.endsWith("/")) normalized = "$normalized/"
        if (!normalized.contains("/api/v1/")) {
            normalized = "${normalized.removeSuffix("/")}/api/v1/"
        }
        baseUrl = normalized
        retrofitInstance = null
    }

    private var retrofitInstance: Retrofit? = null

    /** Supplies the signed-in user's JWT; set once from [com.accidentalarm.app.AccidentAlarmApp]. */
    @Volatile
    var tokenProvider: () -> String? = { null }

    val service: AccidentApiService
        get() {
            if (retrofitInstance == null) {
                val logging = HttpLoggingInterceptor().apply {
                    level = if (BuildConfig.DEBUG) HttpLoggingInterceptor.Level.BASIC else HttpLoggingInterceptor.Level.NONE
                }

                val okHttpClient = OkHttpClient.Builder()
                    .addInterceptor { chain ->
                        val token = tokenProvider()
                        val request = if (token != null && chain.request().header("Authorization") == null) {
                            chain.request().newBuilder().header("Authorization", "Bearer $token").build()
                        } else {
                            chain.request()
                        }
                        chain.proceed(request)
                    }
                    .addInterceptor(logging)
                    .connectTimeout(15, TimeUnit.SECONDS)
                    .readTimeout(15, TimeUnit.SECONDS)
                    .writeTimeout(15, TimeUnit.SECONDS)
                    .build()

                require(baseUrl.isNotBlank()) { "API endpoint is not configured for this APK." }
                retrofitInstance = Retrofit.Builder()
                    .baseUrl(if (baseUrl.endsWith("/")) baseUrl else "$baseUrl/")
                    .client(okHttpClient)
                    .addConverterFactory(GsonConverterFactory.create())
                    .build()
            }
            return retrofitInstance!!.create(AccidentApiService::class.java)
        }
}
