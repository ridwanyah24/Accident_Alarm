package com.accidentalarm.app.detection

import android.content.Context
import androidx.work.*
import com.accidentalarm.app.data.model.CreateIncidentRequest
import com.accidentalarm.app.data.model.FalseAlarmRequest
import com.accidentalarm.app.data.repository.ApiException
import com.accidentalarm.app.data.repository.IncidentRepository
import com.google.gson.Gson
import java.util.concurrent.TimeUnit

/**
 * Retries an accident alert or false-alarm record that could not reach the server
 * (no mobile data at the time). Runs as soon as a network connection is available.
 * The incident keeps the same idempotency key so a retry can never create a duplicate.
 */
class PendingAlertWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {

    override suspend fun doWork(): Result {
        val repository = IncidentRepository(applicationContext)
        val payload = inputData.getString(KEY_PAYLOAD) ?: return Result.failure()
        val outcome = when (inputData.getString(KEY_KIND)) {
            KIND_INCIDENT -> repository.submitIncident(
                gson.fromJson(payload, CreateIncidentRequest::class.java),
                inputData.getString(KEY_IDEMPOTENCY) ?: return Result.failure()
            )
            KIND_FALSE_ALARM -> repository.reportFalseAlarm(gson.fromJson(payload, FalseAlarmRequest::class.java))
            else -> return Result.failure()
        }
        val error = outcome.exceptionOrNull() ?: return Result.success()
        // Validation / auth errors will never succeed on retry.
        if (error is ApiException && error.httpCode in 400..499 && error.httpCode != 429) return Result.failure()
        return if (runAttemptCount < MAX_ATTEMPTS) Result.retry() else Result.failure()
    }

    companion object {
        private const val KEY_KIND = "kind"
        private const val KEY_PAYLOAD = "payload"
        private const val KEY_IDEMPOTENCY = "idempotency"
        private const val KIND_INCIDENT = "incident"
        private const val KIND_FALSE_ALARM = "false_alarm"
        private const val MAX_ATTEMPTS = 20
        private val gson = Gson()

        fun enqueueIncident(context: Context, request: CreateIncidentRequest, idempotencyKey: String) =
            enqueue(context, workDataOf(KEY_KIND to KIND_INCIDENT, KEY_PAYLOAD to gson.toJson(request), KEY_IDEMPOTENCY to idempotencyKey))

        fun enqueueFalseAlarm(context: Context, request: FalseAlarmRequest) =
            enqueue(context, workDataOf(KEY_KIND to KIND_FALSE_ALARM, KEY_PAYLOAD to gson.toJson(request)))

        private fun enqueue(context: Context, data: Data) {
            val work = OneTimeWorkRequestBuilder<PendingAlertWorker>()
                .setInputData(data)
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
                .build()
            WorkManager.getInstance(context).enqueue(work)
        }
    }
}
