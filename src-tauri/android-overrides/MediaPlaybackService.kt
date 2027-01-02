package com.mosheng.desktop

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.drawable.Icon
import android.media.MediaMetadata
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.net.wifi.WifiManager
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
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

    private const val WAKE_LOCK_TIMEOUT_MS = 15 * 60 * 1000L
    private const val PAUSE_RELEASE_DELAY_MS = 15 * 1000L
    private const val END_GUARD_POLL_INTERVAL_MS = 1500L
    private const val END_GUARD_MAX_POLLS = 20

    init {
      try {
        System.loadLibrary("mosheng_lib")
      } catch (_: Throwable) {
      }
    }

    @JvmStatic external fun nativeRegisterService(service: MediaPlaybackService)
    @JvmStatic external fun nativePlay(): Boolean
    @JvmStatic external fun nativePause(): Boolean
    @JvmStatic external fun nativeSeek(posMs: Long): Boolean
    @JvmStatic external fun nativeNext(): Boolean
    @JvmStatic external fun nativePrev(): Boolean

    @Volatile
    var isSessionActive: Boolean = false
      private set

    @Volatile
    private var activeInstance: MediaPlaybackService? = null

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
          // 确保熄屏或退后台时被系统暂停/节流的 WebView 立刻恢复执行 JS 控制回调
          view.onResume()
          view.resumeTimers()
          view.evaluateJavascript(js, null)
        } catch (_: Throwable) {
        }
      }
    }

    fun updatePosition(newPositionMs: Long) {
      val instance = activeInstance ?: return
      mainHandler.post {
        instance.positionMs = newPositionMs.coerceAtLeast(0L)
        instance.syncMediaSessionAndNotification()
        instance.scheduleEndOfTrackGuard()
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
      val instance = activeInstance
      if (instance != null) {
        // 服务已在运行：直接内存同步，彻底规避 Android 12+ 后台 startForegroundService 限制
        mainHandler.post {
          instance.applyUpdate(
            nextTitle = title.takeIf { it.isNotBlank() } ?: "墨声 Mosheng",
            nextArtist = artist,
            nextAlbum = album.takeIf { it.isNotBlank() } ?: "墨声 Mosheng",
            nextArtworkUrl = artworkUrl,
            nextPlaying = isPlaying,
            nextPositionMs = positionMs.coerceAtLeast(0L),
            nextDurationMs = durationMs.coerceAtLeast(0L),
            nextRate = rate.coerceIn(0.5f, 2.0f),
          )
        }
        return
      }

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
  private var receiverRegistered = false
  private var wakeLock: PowerManager.WakeLock? = null
  private var wifiLock: WifiManager.WifiLock? = null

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
  private var endGuardPollCount = 0

  private val releaseLocksRunnable = Runnable {
    releaseLocks()
  }

  // 熄屏曲目结束循环守护：
  // 防止 WebView 在锁屏/后台被系统深度节流导致 Rust ended 事件迟迟不触发 React 切歌，
  // 且覆盖音频头估算时长与实际解码时长有几秒偏差的场景：进入尾段后每 1.5s 主动唤醒 WebView 核对，
  // 直到切到下一首（applyUpdate 重置）或暂停。
  private val endOfTrackGuardRunnable = object : Runnable {
    override fun run() {
      if (!isPlaying) return
      acquireLocks()
      dispatchToWeb("checkEnded")
      endGuardPollCount += 1
      if (endGuardPollCount < END_GUARD_MAX_POLLS) {
        mainHandler.postDelayed(this, END_GUARD_POLL_INTERVAL_MS)
      }
    }
  }

  // 使用动态 BroadcastReceiver 接收通知栏按钮点击，绕开 Android 12+ 暂停后后台启动 Service 限制
  private val controlReceiver = object : BroadcastReceiver() {
    override fun onReceive(context: Context?, intent: Intent?) {
      handleControlAction(intent?.action)
    }
  }

  override fun onCreate() {
    super.onCreate()
    activeInstance = this
    isSessionActive = true
    notificationManager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    ensureChannel()
    initLocks()
    try {
      nativeRegisterService(this)
    } catch (_: Throwable) {
    }

    val filter = IntentFilter().apply {
      addAction(ACTION_PLAY)
      addAction(ACTION_PAUSE)
      addAction(ACTION_TOGGLE)
      addAction(ACTION_NEXT)
      addAction(ACTION_PREV)
      addAction(ACTION_STOP)
    }
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        registerReceiver(controlReceiver, filter, Context.RECEIVER_NOT_EXPORTED)
      } else {
        @Suppress("UnspecifiedRegisterReceiverFlag")
        registerReceiver(controlReceiver, filter)
      }
      receiverRegistered = true
    } catch (_: Throwable) {
    }

    mediaSession = MediaSession(this, "MoshengMediaSession").apply {
      setCallback(object : MediaSession.Callback() {
        override fun onPlay() {
          triggerPlay()
        }

        override fun onPause() {
          triggerPause()
        }

        override fun onSkipToNext() {
          triggerNext()
        }

        override fun onSkipToPrevious() {
          triggerPrev()
        }

        override fun onSeekTo(pos: Long) {
          triggerSeek(pos.coerceAtLeast(0L))
        }

        override fun onStop() {
          triggerPause()
        }
      })
      isActive = true
    }
  }

  private fun triggerPlay() {
    optimisticSetPlaying(true)
    val handled = try {
      nativePlay()
    } catch (_: Throwable) {
      false
    }
    // 原生已立即恢复播放，顺带通知 WebView（若在后台挂起，回前台后会同步按钮态）
    dispatchToWeb(if (handled) "syncPlay" else "play")
  }

  private fun triggerPause() {
    optimisticSetPlaying(false)
    val handled = try {
      nativePause()
    } catch (_: Throwable) {
      false
    }
    dispatchToWeb(if (handled) "syncPause" else "pause")
  }

  private fun triggerSeek(posMs: Long) {
    positionMs = posMs.coerceAtLeast(0L)
    syncMediaSessionAndNotification()
    scheduleEndOfTrackGuard()
    val handled = try {
      nativeSeek(positionMs)
    } catch (_: Throwable) {
      false
    }
    dispatchToWeb(if (handled) "syncSeek" else "seek", positionMs)
  }

  private fun triggerNext() {
    acquireLocks()
    val handled = try {
      nativeNext()
    } catch (_: Throwable) {
      false
    }
    // 原生队列直切成功时，Rust 已直接开播并回调 onNativeTrackChanged 刷新灵动岛，完全不依赖 WebView
    if (!handled) {
      dispatchToWeb("next")
    }
  }

  private fun triggerPrev() {
    acquireLocks()
    val handled = try {
      nativePrev()
    } catch (_: Throwable) {
      false
    }
    if (!handled) {
      dispatchToWeb("prev")
    }
  }

  /** 由 Rust 原生播放器通过 JNI 直接回调：锁屏/后台切歌或自动下一首时零延迟更新灵动岛与锁屏通知 */
  fun onNativeTrackChanged(
    title: String,
    artist: String,
    album: String,
    artworkUrl: String,
    nextDurationMs: Long,
    playing: Boolean,
  ) {
    mainHandler.post {
      applyUpdate(
        nextTitle = title.takeIf { it.isNotBlank() } ?: "墨声 Mosheng",
        nextArtist = artist,
        nextAlbum = album.takeIf { it.isNotBlank() } ?: "墨声 Mosheng",
        nextArtworkUrl = artworkUrl,
        nextPlaying = playing,
        nextPositionMs = 0L,
        nextDurationMs = nextDurationMs.coerceAtLeast(0L),
        nextRate = playbackRate,
      )
    }
  }

  private fun initLocks() {
    try {
      val pm = getSystemService(Context.POWER_SERVICE) as? PowerManager
      wakeLock = pm?.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Mosheng::MediaPlayback")?.apply {
        setReferenceCounted(false)
      }
    } catch (_: Throwable) {
    }
    try {
      val wm = applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
      val mode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        WifiManager.WIFI_MODE_FULL_LOW_LATENCY
      } else {
        @Suppress("DEPRECATION")
        WifiManager.WIFI_MODE_FULL_HIGH_PERF
      }
      wifiLock = wm?.createWifiLock(mode, "Mosheng::MediaWifi")?.apply {
        setReferenceCounted(false)
      }
    } catch (_: Throwable) {
    }
  }

  private fun acquireLocks() {
    mainHandler.removeCallbacks(releaseLocksRunnable)
    try {
      wakeLock?.acquire(WAKE_LOCK_TIMEOUT_MS)
    } catch (_: Throwable) {
    }
    try {
      if (wifiLock?.isHeld == false) {
        wifiLock?.acquire()
      }
    } catch (_: Throwable) {
    }
  }

  private fun scheduleReleaseLocks() {
    mainHandler.removeCallbacks(releaseLocksRunnable)
    mainHandler.postDelayed(releaseLocksRunnable, PAUSE_RELEASE_DELAY_MS)
  }

  private fun releaseLocks() {
    mainHandler.removeCallbacks(releaseLocksRunnable)
    try {
      if (wakeLock?.isHeld == true) {
        wakeLock?.release()
      }
    } catch (_: Throwable) {
    }
    try {
      if (wifiLock?.isHeld == true) {
        wifiLock?.release()
      }
    } catch (_: Throwable) {
    }
  }

  private fun scheduleEndOfTrackGuard() {
    mainHandler.removeCallbacks(endOfTrackGuardRunnable)
    endGuardPollCount = 0
    if (!isPlaying || durationMs <= 0L) return
    val remaining = ((durationMs - positionMs).coerceAtLeast(0L) / playbackRate.coerceAtLeast(0.5f)).toLong()
    // 提前 500ms 进入尾段核对，若尚未结束则每 1.5s 持续核对直至自动切歌
    val delayMs = (remaining - 500L).coerceIn(500L, 20 * 60 * 1000L)
    mainHandler.postDelayed(endOfTrackGuardRunnable, delayMs)
  }

  private fun optimisticSetPlaying(playing: Boolean) {
    if (isPlaying == playing) return
    isPlaying = playing
    if (playing) {
      acquireLocks()
    } else {
      scheduleReleaseLocks()
    }
    scheduleEndOfTrackGuard()
    syncMediaSessionAndNotification()
  }

  private fun handleControlAction(action: String?) {
    when (action) {
      ACTION_PLAY -> triggerPlay()
      ACTION_PAUSE -> triggerPause()
      ACTION_TOGGLE -> {
        if (isPlaying) triggerPause() else triggerPlay()
      }
      ACTION_NEXT -> triggerNext()
      ACTION_PREV -> triggerPrev()
      ACTION_STOP -> {
        try {
          nativePause()
        } catch (_: Throwable) {
        }
        isPlaying = false
        isSessionActive = false
        mainHandler.removeCallbacks(endOfTrackGuardRunnable)
        releaseLocks()
        stopForegroundCompat(true)
        stopSelf()
      }
    }
  }

  private fun applyUpdate(
    nextTitle: String,
    nextArtist: String,
    nextAlbum: String,
    nextArtworkUrl: String,
    nextPlaying: Boolean,
    nextPositionMs: Long,
    nextDurationMs: Long,
    nextRate: Float,
  ) {
    isSessionActive = true
    isPlaying = nextPlaying
    positionMs = nextPositionMs
    durationMs = nextDurationMs
    playbackRate = nextRate

    currentTitle = nextTitle
    currentArtist = nextArtist
    currentAlbum = nextAlbum

    if (nextPlaying) {
      acquireLocks()
    } else {
      scheduleReleaseLocks()
    }
    scheduleEndOfTrackGuard()

    if (nextArtworkUrl != currentArtworkUrl) {
      currentArtworkUrl = nextArtworkUrl
      currentArtwork = null
      if (nextArtworkUrl.startsWith("http://") || nextArtworkUrl.startsWith("https://")) {
        fetchArtworkAsync(nextArtworkUrl)
      }
    }

    syncMediaSessionAndNotification()
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    when (intent?.action) {
      ACTION_PLAY, ACTION_PAUSE, ACTION_TOGGLE, ACTION_NEXT, ACTION_PREV, ACTION_STOP -> {
        handleControlAction(intent.action)
      }
      ACTION_UPDATE -> {
        applyUpdate(
          nextTitle = intent.getStringExtra(EXTRA_TITLE)?.takeIf { it.isNotBlank() } ?: "墨声 Mosheng",
          nextArtist = intent.getStringExtra(EXTRA_ARTIST) ?: "",
          nextAlbum = intent.getStringExtra(EXTRA_ALBUM)?.takeIf { it.isNotBlank() } ?: "墨声 Mosheng",
          nextArtworkUrl = intent.getStringExtra(EXTRA_ARTWORK) ?: "",
          nextPlaying = intent.getBooleanExtra(EXTRA_PLAYING, false),
          nextPositionMs = intent.getLongExtra(EXTRA_POSITION_MS, 0L).coerceAtLeast(0L),
          nextDurationMs = intent.getLongExtra(EXTRA_DURATION_MS, 0L).coerceAtLeast(0L),
          nextRate = intent.getFloatExtra(EXTRA_RATE, 1.0f).coerceIn(0.5f, 2.0f),
        )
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

  private fun broadcastActionIntent(action: String, requestCode: Int): PendingIntent {
    val intent = Intent(action).apply {
      setPackage(packageName)
    }
    val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    return PendingIntent.getBroadcast(this, requestCode, intent, flags)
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
      broadcastActionIntent(ACTION_PREV, 101),
    ).build()

    val toggleAction = Notification.Action.Builder(
      Icon.createWithResource(
        this,
        if (isPlaying) android.R.drawable.ic_media_pause else android.R.drawable.ic_media_play,
      ),
      if (isPlaying) "暂停" else "播放",
      broadcastActionIntent(ACTION_TOGGLE, 102),
    ).build()

    val nextAction = Notification.Action.Builder(
      Icon.createWithResource(this, android.R.drawable.ic_media_next),
      "下一首",
      broadcastActionIntent(ACTION_NEXT, 103),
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
    mainHandler.removeCallbacks(endOfTrackGuardRunnable)
    releaseLocks()
    if (receiverRegistered) {
      try {
        unregisterReceiver(controlReceiver)
      } catch (_: Throwable) {
      }
      receiverRegistered = false
    }
    if (activeInstance === this) {
      activeInstance = null
    }
    isSessionActive = false
    mediaSession.isActive = false
    mediaSession.release()
    artworkExecutor.shutdownNow()
    super.onDestroy()
  }

  override fun onBind(intent: Intent?): IBinder? = null
}
