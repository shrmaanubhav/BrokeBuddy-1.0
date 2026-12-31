package app.brokebuddy.sms

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.provider.Telephony
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.ReadableMap

/**
 * Reads bank SMS from the inbox for the app's parser.
 *
 * Only messages whose sender ID is in the allow-list the app passes (the bank
 * headers in src/sms/senders.js) are returned; every other message is skipped here and
 * never reaches JavaScript. Promotional senders ("-P") are skipped too. The
 * message text stays on the phone: the app uploads only parsed fields.
 *
 * Also keeps the import settings (on/off, last imported SMS time) in the
 * app's private SharedPreferences.
 */
class SmsInboxModule(context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {

  override fun getName() = NAME

  private val prefs
    get() = reactApplicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  private fun granted() =
    ContextCompat.checkSelfPermission(reactApplicationContext, Manifest.permission.READ_SMS) ==
      PackageManager.PERMISSION_GRANTED

  @ReactMethod
  fun hasPermission(promise: Promise) {
    promise.resolve(granted())
  }

  /**
   * Messages from allowed senders received after `sinceMillis`, oldest first,
   * at most `limit`. Each: { id, sender, body, date } (date in epoch ms).
   */
  @ReactMethod
  fun readBankSms(senders: ReadableArray, sinceMillis: Double, limit: Double, promise: Promise) {
    if (!granted()) {
      promise.reject("NO_PERMISSION", "SMS permission not granted")
      return
    }
    val allowed = (0 until senders.size()).mapNotNull { senders.getString(it)?.uppercase() }.toSet()
    val max = limit.toInt().coerceIn(1, MAX_MESSAGES)

    Thread {
      try {
        val result = Arguments.createArray()
        var count = 0
        reactApplicationContext.contentResolver.query(
          Telephony.Sms.Inbox.CONTENT_URI,
          arrayOf(Telephony.Sms._ID, Telephony.Sms.ADDRESS, Telephony.Sms.BODY, Telephony.Sms.DATE),
          "${Telephony.Sms.DATE} > ?",
          arrayOf(sinceMillis.toLong().toString()),
          "${Telephony.Sms.DATE} ASC",
        )?.use { cursor ->
          val idCol = cursor.getColumnIndexOrThrow(Telephony.Sms._ID)
          val addressCol = cursor.getColumnIndexOrThrow(Telephony.Sms.ADDRESS)
          val bodyCol = cursor.getColumnIndexOrThrow(Telephony.Sms.BODY)
          val dateCol = cursor.getColumnIndexOrThrow(Telephony.Sms.DATE)
          while (count < max && cursor.moveToNext()) {
            val header = senderHeader(cursor.getString(addressCol)) ?: continue
            if (header !in allowed) continue
            val body = cursor.getString(bodyCol) ?: continue
            if (body.length > MAX_BODY) continue
            val item = Arguments.createMap()
            item.putString("id", cursor.getLong(idCol).toString())
            item.putString("sender", header)
            item.putString("body", body)
            item.putDouble("date", cursor.getLong(dateCol).toDouble())
            result.pushMap(item)
            count += 1
          }
        }
        promise.resolve(result)
      } catch (e: Exception) {
        promise.reject("READ_FAILED", "Couldn't read SMS", e)
      }
    }.start()
  }

  /** { enabled, lastSyncedAt (newest SMS imported), lastCheckedAt (last run) } */
  @ReactMethod
  fun getState(promise: Promise) {
    val state = Arguments.createMap()
    state.putBoolean("enabled", prefs.getBoolean(KEY_ENABLED, false))
    state.putDouble("lastSyncedAt", prefs.getLong(KEY_LAST, 0L).toDouble())
    state.putDouble("lastCheckedAt", prefs.getLong(KEY_CHECKED, 0L).toDouble())
    promise.resolve(state)
  }

  /** Updates the keys given: enabled (boolean), lastSyncedAt and lastCheckedAt (epoch ms). */
  @ReactMethod
  fun setState(state: ReadableMap, promise: Promise) {
    val edit = prefs.edit()
    if (state.hasKey("enabled")) edit.putBoolean(KEY_ENABLED, state.getBoolean("enabled"))
    if (state.hasKey("lastSyncedAt")) edit.putLong(KEY_LAST, state.getDouble("lastSyncedAt").toLong())
    if (state.hasKey("lastCheckedAt")) edit.putLong(KEY_CHECKED, state.getDouble("lastCheckedAt").toLong())
    edit.apply()
    promise.resolve(null)
  }

  companion object {
    const val NAME = "SmsInbox"
    private const val PREFS = "app.brokebuddy.sms"
    private const val KEY_ENABLED = "enabled"
    private const val KEY_LAST = "lastSyncedAt"
    private const val KEY_CHECKED = "lastCheckedAt"
    private const val MAX_MESSAGES = 5000
    private const val MAX_BODY = 1000

    // "VM-SBIUPI", "AD-SBIINB-S", "JD-UNIONB-T" -> the header; "-P" (promotional) -> null.
    private val DLT_SENDER = Regex("^[A-Z]{2}-([A-Z0-9]{3,11})(?:-([A-Z]))?$")
    private val BARE_HEADER = Regex("^[A-Z]{3,11}$")

    /** The sender header of an SMS address, or null for phone numbers and promotional senders. */
    fun senderHeader(address: String?): String? {
      val value = address?.trim()?.uppercase() ?: return null
      DLT_SENDER.matchEntire(value)?.let { match ->
        val kind = match.groupValues[2]
        return if (kind == "P") null else match.groupValues[1]
      }
      return if (BARE_HEADER.matches(value)) value else null
    }
  }
}
