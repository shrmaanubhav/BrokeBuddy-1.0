package app.brokebuddy.settings

import android.content.Context
import androidx.appcompat.app.AppCompatDelegate
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

/**
 * The user's theme choice: "system", "light" or "dark", kept in the app's
 * private SharedPreferences. [applySaved] runs at app start, before any
 * screen draws, so the app (and native dialogs such as the date picker)
 * opens in the right theme without a flash. JavaScript reads the choice from
 * this module's constants and switches the running app itself.
 */
class ThemeSettingModule(context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {

  override fun getName() = NAME

  override fun getConstants(): Map<String, Any> = mapOf("theme" to saved(reactApplicationContext))

  /** Saves the choice for the next start; unknown values are ignored. */
  @ReactMethod
  fun save(theme: String) {
    if (theme !in CHOICES) return
    reactApplicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY_THEME, theme).apply()
  }

  companion object {
    const val NAME = "ThemeSetting"
    private const val PREFS = "app.brokebuddy.settings"
    private const val KEY_THEME = "theme"
    private val CHOICES = setOf("system", "light", "dark")

    fun saved(context: Context): String =
      context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_THEME, null)?.takeIf { it in CHOICES } ?: "system"

    /** Sets Android's night mode from the saved choice. */
    fun applySaved(context: Context) {
      AppCompatDelegate.setDefaultNightMode(
        when (saved(context)) {
          "light" -> AppCompatDelegate.MODE_NIGHT_NO
          "dark" -> AppCompatDelegate.MODE_NIGHT_YES
          else -> AppCompatDelegate.MODE_NIGHT_FOLLOW_SYSTEM
        },
      )
    }
  }
}
