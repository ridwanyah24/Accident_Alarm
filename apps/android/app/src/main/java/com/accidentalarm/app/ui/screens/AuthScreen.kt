package com.accidentalarm.app.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.accidentalarm.app.R
import com.accidentalarm.app.data.repository.AccountRepository
import com.accidentalarm.app.ui.theme.*
import kotlinx.coroutines.launch

/** Sign in or create a reporter account (needed for crash detection and emergency contacts). */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AuthScreen(onNavigateBack: () -> Unit, onSignedIn: () -> Unit) {
    val context = LocalContext.current
    val repo = remember { AccountRepository(context) }
    val scope = rememberCoroutineScope()

    var registering by remember { mutableStateOf(true) }
    var fullName by remember { mutableStateOf("") }
    var email by remember { mutableStateOf("") }
    var phone by remember { mutableStateOf("+234") }
    var password by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    fun submit() {
        error = when {
            !email.contains("@") -> "Enter a valid email address."
            registering && fullName.trim().length < 2 -> "Enter your full name."
            registering && !AccountRepository.isValidPhone(phone) -> "Enter your phone number in international format, e.g. +2348012345678."
            registering && password.length < 8 -> "Password must be at least 8 characters."
            password.isEmpty() -> "Enter your password."
            else -> null
        }
        if (error != null) return
        busy = true
        scope.launch {
            val result = if (registering) repo.register(fullName, email, phone, password) else repo.login(email, password)
            busy = false
            result.fold(onSuccess = { onSignedIn() }, onFailure = { error = it.message ?: "Something went wrong." })
        }
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text(if (registering) "Create account" else "Sign in", fontWeight = FontWeight.Bold) },
                navigationIcon = {
                    IconButton(onClick = onNavigateBack) {
                        Icon(Icons.Default.ArrowBack, contentDescription = stringResource(R.string.cd_back))
                    }
                },
                colors = TopAppBarDefaults.topAppBarColors(containerColor = BgPrimary)
            )
        },
        containerColor = BgPrimary
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .background(BgPrimary)
                .verticalScroll(rememberScrollState())
                .padding(20.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Text(
                "An account lets AccidentAlarm detect crashes while you drive and alert your emergency contacts automatically.",
                color = TextSecondary, fontSize = 13.sp
            )
            if (registering) {
                OutlinedTextField(fullName, { fullName = it }, label = { Text("Full name") }, singleLine = true, modifier = Modifier.fillMaxWidth())
            }
            OutlinedTextField(
                email, { email = it }, label = { Text("Email") }, singleLine = true,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
                modifier = Modifier.fillMaxWidth()
            )
            if (registering) {
                OutlinedTextField(
                    phone, { phone = it }, label = { Text("Your phone number") }, singleLine = true,
                    supportingText = { Text("International format, e.g. +2348012345678") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
                    modifier = Modifier.fillMaxWidth()
                )
            }
            OutlinedTextField(
                password, { password = it }, label = { Text("Password") }, singleLine = true,
                visualTransformation = PasswordVisualTransformation(),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
                supportingText = if (registering) ({ Text("At least 8 characters") }) else null,
                modifier = Modifier.fillMaxWidth()
            )
            error?.let { Text(it, color = EmergencyRed, fontSize = 13.sp) }
            Button(
                onClick = { submit() },
                enabled = !busy,
                modifier = Modifier.fillMaxWidth().height(52.dp)
            ) {
                if (busy) CircularProgressIndicator(modifier = Modifier.size(20.dp), strokeWidth = 2.dp)
                else Text(if (registering) "Create account" else "Sign in", fontWeight = FontWeight.Bold)
            }
            TextButton(onClick = { registering = !registering; error = null }, modifier = Modifier.fillMaxWidth()) {
                Text(if (registering) "Already have an account? Sign in" else "New here? Create an account")
            }
        }
    }
}
