package net.artkitty.anymd

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.*
import androidx.compose.ui.graphics.Color
import net.artkitty.anymd.ui.MainComposeScreen
import net.artkitty.anymd.ui.SettingsCompose

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            val kawaiianDark = darkColorScheme(
                primary = Color(0xFF8B5CF6),
                secondary = Color(0xFFC4B5FD),
                background = Color(0xFF0F0A1C),
                surface = Color(0xFF1E1B4B),
                onPrimary = Color.White,
                onSecondary = Color(0xFF1E1B4B)
            )
            MaterialTheme(colorScheme = kawaiianDark) {
                var showSettings by remember { mutableStateOf(false) }
                if (showSettings) {
                    SettingsCompose(onBack = { showSettings = false })
                } else {
                    MainComposeScreen(onToggleSettings = { showSettings = true })
                }
            }
        }
    }
}
