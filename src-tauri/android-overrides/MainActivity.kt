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

  override fun onPause() {
    super.onPause()
    // WryActivity.onPause() 会调用 mWebView.onPause() 导致退后台后 JS 线程挂起，
    // 灵动岛/锁屏/通知栏控制以及切歌回调都会阻塞直到切回应用。
    // 当媒体会话处于活跃状态时，立即恢复 WebView 保持后台控制即时响应。
    if (MediaPlaybackService.isSessionActive) {
      attachedWebView?.onResume()
      attachedWebView?.resumeTimers()
    }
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
  }
}
