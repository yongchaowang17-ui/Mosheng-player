package com.mosheng.desktop

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.drawable.Icon
import android.media.MediaMetadata
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.webkit.WebView
import java.lang.ref.WeakReference
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

class MediaPlaybackService : Service() {
  companion object {
    const val CHANNEL_ID = "mosheng_media_playback"
    const val NOTIFICATION_ID = 20261

    const val ACTION_UPDATE = "com.mosheng.desktop.MEDIA_UPDATE"
    const val ACTION_PLAY = "com.mosheng.desktop.MEDIA_PLAY"
    const val ACTION_PAUSE = "com.mosheng.desktop.MEDIA_PAUSE"
    const val ACTION_TOGGLE = "com.mosheng.desktop.MEDIA_TOGGLE"
    const val ACTION_NEXT = "com.mosheng.desktop.MEDIA_NEXT"
    const val ACTION_PREV = "com.mosheng.desktop.MEDIA_PREV"
    const val ACTION_STOP = "com.mosheng.desktop.MEDIA_STOP"

    const val EXTRA_TITLE = "title"
    const val EXTRA_ARTIST = "artist"
    const val EXTRA_ALBUM = "album"
    const val EXTRA_ARTWORK = "artwork"
    const val EXTRA_PLAYING = "playing"
    const val EXTRA_POSITION_MS = "position_ms"
    const val EXTRA_DURATION_MS = "duration_ms"
    const val EXTRA_RATE = "rate"

    @Volatile
    private var webViewRef: WeakReference<WebView>? = null
    private val mainHandler = Handler(Looper.getMainLooper())

    fun attachWebView(webView: WebView) {
      webViewRef = WeakReference(webView)
    }

    fun dispatchToWeb(action: String, seekMs: Long = -1L) {
      val view = webViewRef?.get() ?: return
      val js = if (seekMs >= 0L) {
        "window.__moshengMediaAction && window.__moshengMediaAction('$action', $seekMs);"
      } else {
        "window.__moshengMediaAction && window.__moshengMediaAction('$action');"
      }
      mainHandler.post {
        try {
          view.evaluateJavascript(js, null)
        } catch (_: Throwable) {
        }
      }
    }

    fun update(
      context: Context,
      title: String,
      artist: String,
      album: String,
      artworkUrl: String,
      isPlaying: Boolean,
      positionMs: Long,
      durationMs: Long,
      rate: Float,
    ) {
      val intent = Intent(context, MediaPlaybackService::class.java).apply {
        action = ACTION_UPDATE
        putExtra(EXTRA_TITLE, title)
        putExtra(EXTRA_ARTIST, artist)
        putExtra(EXTRA_ALBUM, album)
        putExtra(EXTRA_ARTWORK, artworkUrl)
        putExtra(EXTRA_PLAYING, isPlaying)
        putExtra(EXTRA_POSITION_MS, positionMs)
        putExtra(EXTRA_DURATION_MS, durationMs)
        putExtra(EXTRA_RATE, rate)
      }
      try {
        if (isPlaying && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
          context.startForegroundService(intent)
        } else {
          context.startService(intent)
        }
      } catch (_: Throwable) {
      }
    }
  }

  private lateinit var mediaSession: MediaSession
  private lateinit var notificationManager: NotificationManager
  private val artworkExecutor = Executors.newSingleThreadExecutor()

  private var currentTitle = "墨声 Mosheng"
  private var currentArtist = ""
  private var currentAlbum = "墨声 Mosheng"
  private var currentArtworkUrl = ""
  private var currentArtwork: Bitmap? = null
  private var isPlaying = false
  private var positionMs = 0L
  private var durationMs = 0L
  private var playbackRate = 1.0f
  private var foregroundStarted = false

  override fun onCreate() {
    super.onCreate()
    notificationManager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    ensureChannel()

    mediaSession = MediaSession(this, "MoshengMediaSession").apply {
      setCallback(object : MediaSession.Callback() {
        override fun onPlay() {
          dispatchToWeb("play")
        }

        override fun onPause() {
          dispatchToWeb("pause")
        }

        override fun onSkipToNext() {
          dispatchToWeb("next")
        }

        override fun onSkipToPrevious() {
          dispatchToWeb("prev")
        }

        override fun onSeekTo(pos: Long) {
          dispatchToWeb("seek", pos.coerceAtLeast(0L))
        }

        override fun onStop() {
          dispatchToWeb("pause")
        }
      })
      isActive = true
    }
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    when (intent?.action) {
      ACTION_PLAY -> dispatchToWeb("play")
      ACTION_PAUSE -> dispatchToWeb("pause")
      ACTION_TOGGLE -> dispatchToWeb(if (isPlaying) "pause" else "play")
      ACTION_NEXT -> dispatchToWeb("next")
      ACTION_PREV -> dispatchToWeb("prev")
      ACTION_STOP -> {
        isPlaying = false
        stopForegroundCompat(true)
        stopSelf()
      }
      ACTION_UPDATE -> {
        val nextTitle = intent.getStringExtra(EXTRA_TITLE)?.takeIf { it.isNotBlank() } ?: "墨声 Mosheng"
        val nextArtist = intent.getStringExtra(EXTRA_ARTIST) ?: ""
        val nextAlbum = intent.getStringExtra(EXTRA_ALBUM)?.takeIf { it.isNotBlank() } ?: "墨声 Mosheng"
        val nextArtworkUrl = intent.getStringExtra(EXTRA_ARTWORK) ?: ""
        isPlaying = intent.getBooleanExtra(EXTRA_PLAYING, false)
        positionMs = intent.getLongExtra(EXTRA_POSITION_MS, 0L).coerceAtLeast(0L)
        durationMs = intent.getLongExtra(EXTRA_DURATION_MS, 0L).coerceAtLeast(0L)
        playbackRate = intent.getFloatExtra(EXTRA_RATE, 1.0f).coerceIn(0.5f, 2.0f)

        currentTitle = nextTitle
        currentArtist = nextArtist
        currentAlbum = nextAlbum

        if (nextArtworkUrl != currentArtworkUrl) {
          currentArtworkUrl = nextArtworkUrl
          currentArtwork = null
          if (nextArtworkUrl.startsWith("http://") || nextArtworkUrl.startsWith("https://")) {
            fetchArtworkAsync(nextArtworkUrl)
          }
        }

        syncMediaSessionAndNotification()
      }
    }
    return START_NOT_STICKY
  }

  private fun fetchArtworkAsync(urlStr: String) {
    artworkExecutor.execute {
      try {
        val conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
          connectTimeout = 6000
          readTimeout = 6000
          setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 14)")
        }
        conn.inputStream.use { input ->
          val raw = BitmapFactory.decodeStream(input)
          if (raw != null) {
            val scaled = Bitmap.createScaledBitmap(raw, 256, 256, true)
            if (scaled !== raw) raw.recycle()
            mainHandler.post {
              if (currentArtworkUrl == urlStr) {
                currentArtwork = scaled
                syncMediaSessionAndNotification()
              }
            }
          }
        }
        conn.disconnect()
      } catch (_: Throwable) {
      }
    }
  }

  private fun ensureChannel() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val channel = NotificationChannel(
        CHANNEL_ID,
        "音乐播放控制",
        NotificationManager.IMPORTANCE_LOW,
      ).apply {
        description = "锁屏、状态栏与灵动岛音乐播放控制"
        setShowBadge(false)
        lockscreenVisibility = Notification.VISIBILITY_PUBLIC
      }
      notificationManager.createNotificationChannel(channel)
    }
  }

  private fun syncMediaSessionAndNotification() {
    val metaBuilder = MediaMetadata.Builder()
      .putString(MediaMetadata.METADATA_KEY_TITLE, currentTitle)
      .putString(MediaMetadata.METADATA_KEY_ARTIST, currentArtist)
      .putString(MediaMetadata.METADATA_KEY_ALBUM, currentAlbum)
      .putLong(MediaMetadata.METADATA_KEY_DURATION, durationMs)
    currentArtwork?.let {
      metaBuilder.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, it)
      metaBuilder.putBitmap(MediaMetadata.METADATA_KEY_ART, it)
    }
    mediaSession.setMetadata(metaBuilder.build())

    val actions = PlaybackState.ACTION_PLAY or
      PlaybackState.ACTION_PAUSE or
      PlaybackState.ACTION_PLAY_PAUSE or
      PlaybackState.ACTION_SKIP_TO_NEXT or
      PlaybackState.ACTION_SKIP_TO_PREVIOUS or
      PlaybackState.ACTION_SEEK_TO or
      PlaybackState.ACTION_STOP

    val state = PlaybackState.Builder()
      .setActions(actions)
      .setState(
        if (isPlaying) PlaybackState.STATE_PLAYING else PlaybackState.STATE_PAUSED,
        positionMs,
        if (isPlaying) playbackRate else 0f,
      )
      .build()
    mediaSession.setPlaybackState(state)
    mediaSession.isActive = true

    val notification = buildNotification()
    if (isPlaying) {
      try {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
          startForeground(
            NOTIFICATION_ID,
            notification,
            ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK,
          )
        } else {
          startForeground(NOTIFICATION_ID, notification)
        }
        foregroundStarted = true
      } catch (_: Throwable) {
        notificationManager.notify(NOTIFICATION_ID, notification)
      }
    } else {
      if (foregroundStarted) {
        stopForegroundCompat(false)
        foregroundStarted = false
      }
      notificationManager.notify(NOTIFICATION_ID, notification)
    }
  }

  private fun stopForegroundCompat(removeNotification: Boolean) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
      stopForeground(if (removeNotification) STOP_FOREGROUND_REMOVE else STOP_FOREGROUND_DETACH)
    } else {
      @Suppress("DEPRECATION")
      stopForeground(removeNotification)
    }
  }

  private fun serviceActionIntent(action: String, requestCode: Int): PendingIntent {
    val intent = Intent(this, MediaPlaybackService::class.java).apply {
      this.action = action
    }
    val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    return PendingIntent.getService(this, requestCode, intent, flags)
  }

  private fun buildNotification(): Notification {
    val launchIntent = Intent(this, MainActivity::class.java).apply {
      flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
    }
    val contentIntent = PendingIntent.getActivity(
      this,
      100,
      launchIntent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )

    val prevAction = Notification.Action.Builder(
      Icon.createWithResource(this, android.R.drawable.ic_media_previous),
      "上一首",
      serviceActionIntent(ACTION_PREV, 101),
    ).build()

    val toggleAction = Notification.Action.Builder(
      Icon.createWithResource(
        this,
        if (isPlaying) android.R.drawable.ic_media_pause else android.R.drawable.ic_media_play,
      ),
      if (isPlaying) "暂停" else "播放",
      serviceActionIntent(ACTION_TOGGLE, 102),
    ).build()

    val nextAction = Notification.Action.Builder(
      Icon.createWithResource(this, android.R.drawable.ic_media_next),
      "下一首",
      serviceActionIntent(ACTION_NEXT, 103),
    ).build()

    val style = Notification.MediaStyle()
      .setMediaSession(mediaSession.sessionToken)
      .setShowActionsInCompactView(0, 1, 2)

    val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      Notification.Builder(this, CHANNEL_ID)
    } else {
      @Suppress("DEPRECATION")
      Notification.Builder(this)
    }

    builder
      .setSmallIcon(R.mipmap.ic_launcher)
      .setContentTitle(currentTitle)
      .setContentText(currentArtist)
      .setSubText(currentAlbum)
      .setContentIntent(contentIntent)
      .setVisibility(Notification.VISIBILITY_PUBLIC)
      .setOngoing(isPlaying)
      .setOnlyAlertOnce(true)
      .setStyle(style)
      .addAction(prevAction)
      .addAction(toggleAction)
      .addAction(nextAction)

    currentArtwork?.let { builder.setLargeIcon(it) }
    return builder.build()
  }

  override fun onDestroy() {
    mediaSession.isActive = false
    mediaSession.release()
    artworkExecutor.shutdownNow()
    super.onDestroy()
  }

  override fun onBind(intent: Intent?): IBinder? = null
}
