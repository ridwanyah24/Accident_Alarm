package com.accidentalarm.app.detection

import android.os.Build
import android.os.Bundle
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.accidentalarm.app.ui.theme.*

/**
 * Full-screen alert shown over the lock screen when a possible crash is detected.
 * The countdown itself lives in [CrashAlertController]; this screen only displays it.
 */
class CrashAlertActivity : ComponentActivity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true)
            setTurnScreenOn(true)
        } else {
            @Suppress("DEPRECATION")
            window.addFlags(
                WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
            )
        }
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        setContent {
            AccidentAlarmTheme {
                val state by CrashAlertController.state.collectAsState()
                LaunchedEffect(state) {
                    if (state == CrashAlertState.Idle) finish()
                }
                CrashAlertScreen(
                    state = state,
                    onCancel = { CrashAlertController.cancel(this) },
                    onSendNow = { CrashAlertController.sendNow(this) },
                    onClose = {
                        CrashAlertController.dismiss(this)
                        finish()
                    }
                )
            }
        }
    }
}

@Composable
fun CrashAlertScreen(
    state: CrashAlertState,
    onCancel: () -> Unit,
    onSendNow: () -> Unit,
    onClose: () -> Unit
) {
    val background = when (state) {
        is CrashAlertState.Countdown, CrashAlertState.Sending -> Color(0xFF7F1D1D)
        is CrashAlertState.Cancelled -> BgPrimary
        is CrashAlertState.Sent -> Color(0xFF14532D)
        CrashAlertState.Idle -> BgPrimary
    }
    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(background)
            .padding(24.dp)
            .systemBarsPadding(),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center
    ) {
        when (state) {
            is CrashAlertState.Countdown -> CountdownContent(state, onCancel, onSendNow)
            CrashAlertState.Sending -> {
                CircularProgressIndicator(color = Color.White)
                Spacer(Modifier.height(16.dp))
                Text("Sending accident alert…", color = Color.White, fontSize = 22.sp, fontWeight = FontWeight.Bold)
            }
            is CrashAlertState.Sent -> SentContent(state.result, onClose)
            is CrashAlertState.Cancelled -> {
                Text("Alert cancelled", color = TextPrimary, fontSize = 26.sp, fontWeight = FontWeight.ExtraBold)
                Spacer(Modifier.height(12.dp))
                Text(
                    if (state.recorded) "Nobody was alerted. This false alarm was recorded to help improve detection."
                    else "Nobody was alerted.",
                    color = TextSecondary, textAlign = TextAlign.Center
                )
                Spacer(Modifier.height(32.dp))
                Button(onClick = onClose, modifier = Modifier.fillMaxWidth().height(56.dp)) { Text("Close") }
            }
            CrashAlertState.Idle -> Unit
        }
    }
}

@Composable
private fun CountdownContent(state: CrashAlertState.Countdown, onCancel: () -> Unit, onSendNow: () -> Unit) {
    Text("Possible accident detected", color = Color.White, fontSize = 26.sp, fontWeight = FontWeight.ExtraBold, textAlign = TextAlign.Center)
    Spacer(Modifier.height(8.dp))
    Text(
        "Your emergency contacts and emergency coordinators will be alerted with your location.",
        color = Color(0xFFFEE2E2), textAlign = TextAlign.Center
    )
    Spacer(Modifier.height(32.dp))
    Box(contentAlignment = Alignment.Center, modifier = Modifier.size(200.dp)) {
        CircularProgressIndicator(
            progress = { state.secondsLeft / state.totalSeconds.toFloat() },
            modifier = Modifier.fillMaxSize(),
            color = Color.White,
            strokeWidth = 10.dp,
            trackColor = Color.White.copy(alpha = 0.2f)
        )
        Text(
            "${state.secondsLeft}",
            color = Color.White,
            fontSize = 72.sp,
            fontWeight = FontWeight.ExtraBold,
            modifier = Modifier.semantics { contentDescription = "${state.secondsLeft} seconds until alert is sent" }
        )
    }
    Spacer(Modifier.height(40.dp))
    Button(
        onClick = onCancel,
        shape = RoundedCornerShape(16.dp),
        colors = ButtonDefaults.buttonColors(containerColor = Color.White, contentColor = Color(0xFF7F1D1D)),
        modifier = Modifier.fillMaxWidth().height(80.dp)
    ) {
        Text("I'm OK — Cancel", fontSize = 24.sp, fontWeight = FontWeight.ExtraBold)
    }
    Spacer(Modifier.height(16.dp))
    OutlinedButton(
        onClick = onSendNow,
        colors = ButtonDefaults.outlinedButtonColors(contentColor = Color.White),
        modifier = Modifier.fillMaxWidth().height(52.dp)
    ) {
        Text("Send help now", fontWeight = FontWeight.Bold)
    }
}

@Composable
private fun SentContent(result: DispatchResult, onClose: () -> Unit) {
    Text("Help has been alerted", color = Color.White, fontSize = 26.sp, fontWeight = FontWeight.ExtraBold)
    Spacer(Modifier.height(16.dp))
    Text(
        when {
            result.smsTargets == 0 -> "No emergency contacts are set up to receive SMS."
            else -> "Texted ${result.smsSent} of ${result.smsTargets} emergency contacts."
        },
        color = Color(0xFFDCFCE7), textAlign = TextAlign.Center
    )
    Spacer(Modifier.height(8.dp))
    Text(
        when {
            result.referenceCode != null -> "Report ${result.referenceCode} sent to emergency coordinators."
            result.queuedForRetry -> "No connection. The report will be sent automatically when mobile data returns."
            else -> ""
        },
        color = Color(0xFFDCFCE7), textAlign = TextAlign.Center
    )
    if (!result.hadLocation) {
        Spacer(Modifier.height(8.dp))
        Text("GPS location was not available.", color = EmergencyAmber, textAlign = TextAlign.Center)
    }
    Spacer(Modifier.height(32.dp))
    Button(onClick = onClose, modifier = Modifier.fillMaxWidth().height(56.dp)) { Text("Close") }
}
