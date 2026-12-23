package com.mosheng.desktop

import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge

class MainActivity : TauriActivity() {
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
    MediaPlaybackService.attachWebView(webView)
    webView.addJavascriptInterface(AndroidMediaBridge(this), "MoshengAndroidMedia")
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
