package com.accidentalarm.app

import android.app.Application
import com.accidentalarm.app.data.api.ApiClient
import com.accidentalarm.app.data.local.SessionStorage
import com.accidentalarm.app.detection.AlertNotifications

class AccidentAlarmApp : Application() {
    override fun onCreate() {
        super.onCreate()
        val session = SessionStorage(this)
        ApiClient.tokenProvider = { session.token }
        AlertNotifications.createChannels(this)
    }
}
