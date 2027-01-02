package com.mosheng.desktop

import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge

class MainActivity : TauriActivity() {
  private var attachedWebView: WebView? = null

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
        requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 2026)
      }
    }
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    attachedWebView = webView
    MediaPlaybackService.attachWebView(webView)
    webView.addJavascriptInterface(AndroidMediaBridge(this), "MoshengAndroidMedia")
  }

  private fun keepWebViewAliveIfPlaying() {
    // WryActivity.onPause() / 熄屏 onStop() 会暂停或节流 WebView JS 线程，
    // 导致灵动岛控制、曲目播完自动切下一首与弱网重试在熄屏下无法执行。
    if (MediaPlaybackService.isSessionActive) {
      attachedWebView?.onResume()
      attachedWebView?.resumeTimers()
    }
  }

  override fun onPause() {
    super.onPause()
    keepWebViewAliveIfPlaying()
  }

  override fun onStop() {
    super.onStop()
    keepWebViewAliveIfPlaying()
  }

  private class AndroidMediaBridge(private val activity: MainActivity) {
    @JavascriptInterface
    fun sync(
      title: String,
      artist: String,
      album: String,
      artworkUrl: String,
      isPlaying: Boolean,
      positionMs: Long,
      durationMs: Long,
      rate: Float,
    ) {
      MediaPlaybackService.update(
        context = activity.applicationContext,
        title = title,
        artist = artist,
        album = album,
        artworkUrl = artworkUrl,
        isPlaying = isPlaying,
        positionMs = positionMs,
        durationMs = durationMs,
        rate = rate,
      )
    }

    @JavascriptInterface
    fun notifySeek(positionMs: Long) {
      MediaPlaybackService.updatePosition(positionMs)
    }
  }
}
