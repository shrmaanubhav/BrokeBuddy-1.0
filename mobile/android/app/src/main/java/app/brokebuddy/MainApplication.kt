package app.brokebuddy

import android.app.Application
import com.facebook.react.PackageList
import com.facebook.react.ReactApplication
import com.facebook.react.ReactHost
import com.facebook.react.ReactNativeApplicationEntryPoint.loadReactNative
import com.facebook.react.defaults.DefaultReactHost.getDefaultReactHost
import app.brokebuddy.settings.SettingsPackage
import app.brokebuddy.settings.ThemeSettingModule
import app.brokebuddy.sms.SmsInboxPackage

class MainApplication : Application(), ReactApplication {

  override val reactHost: ReactHost by lazy {
    getDefaultReactHost(
      context = applicationContext,
      packageList =
        PackageList(this).packages.apply {
          // Our own native code (not an npm package, so not autolinked).
          add(SmsInboxPackage())
          add(SettingsPackage())
        },
    )
  }

  override fun onCreate() {
    super.onCreate()
    // The saved light / dark choice, before the first screen draws.
    ThemeSettingModule.applySaved(this)
    loadReactNative(this)
  }
}
