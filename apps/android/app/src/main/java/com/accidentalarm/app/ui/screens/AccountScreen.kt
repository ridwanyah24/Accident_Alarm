package com.accidentalarm.app.ui.screens

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.PersonAdd
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.accidentalarm.app.R
import com.accidentalarm.app.data.model.EmergencyContact
import com.accidentalarm.app.data.repository.AccountRepository
import com.accidentalarm.app.detection.CrashDetectionService
import com.accidentalarm.app.ui.theme.*
import kotlinx.coroutines.launch

private const val MAX_CONTACTS = 5

/** Profile details and emergency contacts. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AccountScreen(onNavigateBack: () -> Unit, onSignedOut: () -> Unit) {
    val context = LocalContext.current
    val repo = remember { AccountRepository(context) }
    val scope = rememberCoroutineScope()
    val profile = repo.session.profile

    var fullName by remember { mutableStateOf(profile?.fullName ?: "") }
    var phone by remember { mutableStateOf(profile?.phone ?: "") }
    var contacts by remember { mutableStateOf(repo.session.contacts) }
    var message by remember { mutableStateOf<String?>(null) }
    var showAdd by remember { mutableStateOf(false) }

    LaunchedEffect(Unit) { contacts = repo.refreshContacts() }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Profile & emergency contacts", fontWeight = FontWeight.Bold) },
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
        LazyColumn(
            modifier = Modifier.fillMaxSize().padding(padding).padding(horizontal = 20.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
            contentPadding = PaddingValues(vertical = 12.dp)
        ) {
            item {
                Text("Your profile", fontWeight = FontWeight.Bold, color = TextPrimary)
                Text(profile?.email ?: "", color = TextMuted, fontSize = 12.sp)
            }
            item {
                OutlinedTextField(fullName, { fullName = it }, label = { Text("Full name") }, singleLine = true, modifier = Modifier.fillMaxWidth())
            }
            item {
                OutlinedTextField(
                    phone, { phone = it }, label = { Text("Phone") }, singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
                    modifier = Modifier.fillMaxWidth()
                )
            }
            item {
                OutlinedButton(onClick = {
                    if (!AccountRepository.isValidPhone(phone)) {
                        message = "Phone must be in international format, e.g. +2348012345678."
                        return@OutlinedButton
                    }
                    scope.launch {
                        message = repo.updateProfile(fullName, phone).fold({ "Profile saved." }, { it.message })
                    }
                }) { Text("Save profile") }
            }

            item {
                Spacer(Modifier.height(8.dp))
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text("Emergency contacts", fontWeight = FontWeight.Bold, color = TextPrimary)
                        Text(
                            "They get an SMS with the time and your location if a crash is detected and you don't cancel.",
                            color = TextSecondary, fontSize = 12.sp
                        )
                    }
                    IconButton(onClick = { showAdd = true }, enabled = contacts.size < MAX_CONTACTS) {
                        Icon(Icons.Default.PersonAdd, contentDescription = "Add emergency contact", tint = EmergencyCyan)
                    }
                }
            }
            if (contacts.isEmpty()) {
                item {
                    Card(colors = CardDefaults.cardColors(containerColor = EmergencyAmber.copy(alpha = 0.15f))) {
                        Text(
                            "Add at least one emergency contact to turn on crash detection.",
                            color = EmergencyAmber, modifier = Modifier.padding(16.dp), fontSize = 13.sp
                        )
                    }
                }
            }
            items(contacts, key = { it.id }) { contact ->
                ContactRow(contact) {
                    scope.launch {
                        repo.deleteContact(contact.id).fold(
                            { contacts = repo.session.contacts },
                            { message = it.message }
                        )
                    }
                }
            }

            message?.let { item { Text(it, color = EmergencyCyan, fontSize = 13.sp) } }

            item {
                Spacer(Modifier.height(16.dp))
                TextButton(onClick = {
                    CrashDetectionService.stop(context)
                    repo.signOut()
                    onSignedOut()
                }) { Text("Sign out", color = EmergencyRed) }
            }
        }
    }

    if (showAdd) {
        AddContactDialog(
            onDismiss = { showAdd = false },
            onSave = { name, number, relationship ->
                scope.launch {
                    repo.addContact(name, number, relationship).fold(
                        { contacts = repo.session.contacts; showAdd = false; message = null },
                        { message = it.message; showAdd = false }
                    )
                }
            }
        )
    }
}

@Composable
private fun ContactRow(contact: EmergencyContact, onDelete: () -> Unit) {
    Card(shape = RoundedCornerShape(12.dp), colors = CardDefaults.cardColors(containerColor = BgTertiary)) {
        Row(Modifier.fillMaxWidth().padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(contact.name, fontWeight = FontWeight.Bold, color = TextPrimary)
                Text(
                    listOfNotNull(contact.phone, contact.relationship).joinToString(" · "),
                    color = TextSecondary, fontSize = 12.sp
                )
            }
            IconButton(onClick = onDelete) {
                Icon(Icons.Default.Delete, contentDescription = "Remove ${contact.name}", tint = TextMuted)
            }
        }
    }
}

@Composable
private fun AddContactDialog(onDismiss: () -> Unit, onSave: (String, String, String?) -> Unit) {
    var name by remember { mutableStateOf("") }
    var phone by remember { mutableStateOf("+234") }
    var relationship by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Add emergency contact") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(name, { name = it }, label = { Text("Name") }, singleLine = true)
                OutlinedTextField(
                    phone, { phone = it }, label = { Text("Phone (+country code)") }, singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone)
                )
                OutlinedTextField(relationship, { relationship = it }, label = { Text("Relationship (optional)") }, singleLine = true)
                error?.let { Text(it, color = EmergencyRed, fontSize = 12.sp) }
            }
        },
        confirmButton = {
            TextButton(onClick = {
                error = when {
                    name.isBlank() -> "Enter a name."
                    !AccountRepository.isValidPhone(phone) -> "Use international format, e.g. +2348012345678."
                    else -> null
                }
                if (error == null) onSave(name, phone, relationship)
            }) { Text("Save") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel") } }
    )
}
