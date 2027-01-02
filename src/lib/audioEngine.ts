import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { isPageResource, isTauriRuntime } from "./http";
import { getReverbMode, type ReverbMode } from "./soundEffects";

export const EQ_FREQUENCIES = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];

export type PlaybackStatus =
  | "idle"
  | "loading"
  | "playing"
  | "paused"
  | "buffering"
  | "sourceRefreshing"
  | "ended"
  | "error";

export type AudioSettings = {
  volume: number;
  muted: boolean;
  eq: number[];
  bypass: boolean;
  bass: number;
  width: number;
  loudness: boolean;
  reverb: number;
  reverbMode: ReverbMode;
  inputGain: number;
  pitch: number;
  surroundEnabled: boolean;
  surroundSpeed: number;
  surroundRadius: number;
};

export type NativeQueueItem = {
  id: string;
  title: string;
  artist: string;
  album: string;
  artworkUrl: string;
  durationMs: number;
  url?: string | null;
  cacheKey?: string | null;
};

export type AudioEngineEvent =
  | { type: "status"; status: PlaybackStatus; error?: string }
  | { type: "time"; currentTime: number; duration: number }
  | { type: "source"; url: string }
  | { type: "ended" }
  | { type: "trackChanged"; trackId: string; index: number; durationMs: number };

type NativePlayerEvent =
  | { type: "status"; status: PlaybackStatus; error?: string | null }
  | { type: "position"; currentMs: number; durationMs?: number | null; bufferedMs: number }
  | { type: "ended" }
  | {
      type: "trackChanged";
      trackId: string;
      index: number;
      title: string;
      artist: string;
      album: string;
      artworkUrl: string;
      durationMs: number;
    }
  | { type: "error"; message: string; retryable: boolean };

export type PlayerEngineSnapshot = {
  status: PlaybackStatus;
  currentMs: number;
  durationMs?: number | null;
  bufferedMs: number;
};

type EventListener = (event: AudioEngineEvent) => void;

const DEFAULT_SETTINGS: AudioSettings = {
  volume: 1.0,
  muted: false,
  eq: Array(EQ_FREQUENCIES.length).fill(0),
  bypass: false,
  bass: 0,
  width: 0,
  loudness: true,
  reverb: 0,
  reverbMode: "none",
  inputGain: 100,
  pitch: 1,
  surroundEnabled: false,
  surroundSpeed: 50,
  surroundRadius: 5,
};

class BrowserAudioEngine {
  private context: AudioContext | null = null;
  private media: HTMLAudioElement | null = null;
  private mediaSource: MediaElementAudioSourceNode | null = null;
  private objectUrl: string | null = null;
  private inputGain: GainNode | null = null;
  private master: GainNode | null = null;
  private dryGain: GainNode | null = null;
  private fxGain: GainNode | null = null;
  private fxInput: GainNode | null = null;
  private filters: BiquadFilterNode[] = [];
  private compressor: DynamicsCompressorNode | null = null;
  private convolver: ConvolverNode | null = null;
  private reverbColor: BiquadFilterNode | null = null;
  private reverbDryGain: GainNode | null = null;
  private reverbWetGain: GainNode | null = null;
  private panner: PannerNode | null = null;
  private widthInput: ChannelSplitterNode | null = null;
  private widthOutput: ChannelMergerNode | null = null;
  private widthToL: GainNode | null = null;
  private widthToR: GainNode | null = null;
  private appliedReverbMode: ReverbMode = "none";
  private surroundTimer: number | null = null;
  private surroundAngle = 0;
  private settings: AudioSettings = { ...DEFAULT_SETTINGS, eq: [...DEFAULT_SETTINGS.eq] };
  private listeners = new Set<EventListener>();
  private requestId = 0;
  private status: PlaybackStatus = "idle";
  private mediaBound = false;
  private fetchController: AbortController | null = null;

  constructor() {
    if (typeof window !== "undefined") {
      const unlock = () => {
        if (!this.context) this.createGraph();
        if (this.context?.state === "suspended") {
          void this.context.resume();
        }
        this.ensureMediaElement();
      };
      window.addEventListener("pointerdown", unlock, { passive: true });
      window.addEventListener("keydown", unlock, { passive: true });
    }
  }

  subscribe(listener: EventListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  getStatus(): PlaybackStatus {
    return this.status;
  }

  private emit(event: AudioEngineEvent): void {
    this.listeners.forEach((listener) => listener(event));
  }

  private setStatus(status: PlaybackStatus, error?: string): void {
    if (this.status === status && !error) return;
    this.status = status;
    this.emit({ type: "status", status, error });
  }

  async ensureStarted(): Promise<void> {
    if (!this.context) this.createGraph();
    if (this.context?.state === "suspended") await this.context.resume();
  }

  private createGraph(): void {
    const AudioContextClass =
      window.AudioContext ??
      (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return;

    this.context = new AudioContextClass({ latencyHint: "playback" });
    this.inputGain = this.context.createGain();
    this.master = this.context.createGain();
    this.dryGain = this.context.createGain();
    this.fxGain = this.context.createGain();
    this.fxInput = this.context.createGain();
    this.compressor = this.context.createDynamicsCompressor();
    this.convolver = this.context.createConvolver();
    this.convolver.normalize = true;
    this.reverbColor = this.context.createBiquadFilter();
    this.reverbDryGain = this.context.createGain();
    this.reverbWetGain = this.context.createGain();
    this.panner = this.context.createPanner();
    this.panner.panningModel = "HRTF";
    this.panner.distanceModel = "inverse";
    this.panner.refDistance = 1;
    this.panner.maxDistance = 12;
    this.widthInput = this.context.createChannelSplitter(2);
    this.widthOutput = this.context.createChannelMerger(2);
    this.widthToL = this.context.createGain();
    this.widthToR = this.context.createGain();

    this.filters = EQ_FREQUENCIES.map((frequency, index) => {
      const filter = this.context!.createBiquadFilter();
      filter.type = "peaking";
      filter.frequency.value = frequency;
      filter.Q.value = 1.4;
      filter.gain.value = 0;
      return filter;
    });

    let previous: AudioNode = this.fxInput;
    this.filters.forEach((filter) => {
      previous.connect(filter);
      previous = filter;
    });
    previous.connect(this.reverbDryGain);
    previous.connect(this.convolver);
    this.convolver.connect(this.reverbColor);
    this.reverbColor.connect(this.reverbWetGain);
    this.reverbDryGain.connect(this.compressor);
    this.reverbWetGain.connect(this.compressor);
    this.compressor.connect(this.panner);
    this.panner.connect(this.widthInput);

    const midBus = this.context.createGain();
    const sideBus = this.context.createGain();
    const midFromL = this.context.createGain();
    const midFromR = this.context.createGain();
    const sideFromL = this.context.createGain();
    const sideFromR = this.context.createGain();
    midFromL.gain.value = 0.5;
    midFromR.gain.value = 0.5;
    sideFromL.gain.value = 1;
    sideFromR.gain.value = -1;
    this.widthInput.connect(midFromL, 0);
    this.widthInput.connect(midFromR, 1);
    this.widthInput.connect(sideFromL, 0);
    this.widthInput.connect(sideFromR, 1);
    midFromL.connect(midBus);
    midFromR.connect(midBus);
    sideFromL.connect(sideBus);
    sideFromR.connect(sideBus);
    midBus.connect(this.widthOutput, 0, 0);
    midBus.connect(this.widthOutput, 0, 1);
    sideBus.connect(this.widthToL);
    sideBus.connect(this.widthToR);
    this.widthToL.connect(this.widthOutput, 0, 0);
    this.widthToR.connect(this.widthOutput, 0, 1);
    this.widthOutput.connect(this.fxGain);

    this.inputGain.connect(this.dryGain);
    this.inputGain.connect(this.fxInput);
    this.dryGain.connect(this.master);
    this.fxGain.connect(this.master);
    this.master.connect(this.context.destination);
    this.convolver.buffer = this.createReverbImpulse(this.context, getReverbMode(this.settings.reverbMode));
    this.applySettings();
    this.setBypassGains(this.settings.bypass, true);
  }

  private createReverbImpulse(context: AudioContext, mode: ReturnType<typeof getReverbMode>): AudioBuffer {
    const length = Math.max(1, Math.floor(context.sampleRate * mode.duration));
    const buffer = context.createBuffer(2, length, context.sampleRate);
    const preDelay = Math.floor(context.sampleRate * mode.preDelay);
    for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
      const data = buffer.getChannelData(channel);
      for (let index = 0; index < data.length; index += 1) {
        if (index < preDelay) {
          data[index] = 0;
          continue;
        }
        const progress = (index - preDelay) / Math.max(1, length - preDelay);
        const envelope = Math.pow(1 - progress, mode.decay);
        const stereoSpread = channel === 0 ? 1 : 0.92;
        data[index] = (Math.random() * 2 - 1) * envelope * stereoSpread;
      }
    }
    return buffer;
  }

  private applyMediaPitch(media: HTMLAudioElement = this.media ?? ({} as HTMLAudioElement)): void {
    if (!media || !("playbackRate" in media)) return;
    const pitch = Math.min(1.5, Math.max(0.5, this.settings.pitch));
    media.preservesPitch = false;
    media.defaultPlaybackRate = pitch;
    media.playbackRate = pitch;
  }

  private syncSurround(): void {
    if (this.surroundTimer !== null) {
      window.clearInterval(this.surroundTimer);
      this.surroundTimer = null;
    }
    if (!this.panner || !this.settings.surroundEnabled) return;

    const radius = this.settings.surroundRadius / 10;
    const updatePosition = () => {
      if (!this.panner) return;
      const radians = (this.surroundAngle * Math.PI) / 180;
      const now = this.context?.currentTime ?? 0;
      this.panner.positionX.setTargetAtTime(Math.sin(radians) * radius, now, 0.015);
      this.panner.positionY.setTargetAtTime(Math.cos(radians) * radius, now, 0.015);
      this.panner.positionZ.setTargetAtTime(Math.cos(radians) * radius, now, 0.015);
    };

    updatePosition();
    const interval = Math.max(8, 101 - this.settings.surroundSpeed);
    this.surroundTimer = window.setInterval(() => {
      this.surroundAngle = (this.surroundAngle + 1) % 360;
      updatePosition();
    }, interval);
  }

  private connectMedia(media: HTMLAudioElement): void {
    if (!this.context || !this.inputGain) return;
    this.mediaSource = this.context.createMediaElementSource(media);
    this.mediaSource.connect(this.inputGain);
    this.applyMediaPitch(media);
  }

  private ensureMediaElement(): HTMLAudioElement {
    if (!this.context) this.createGraph();
    if (!this.media) {
      const media = new Audio();
      media.preload = "auto";
      this.media = media;
      this.connectMedia(media);
    }
    if (!this.mediaBound && this.media) {
      const media = this.media;
      this.mediaBound = true;
      media.addEventListener("loadstart", () => {
        if (this.requestId > 0) this.setStatus("loading");
      });
      media.addEventListener("loadedmetadata", () => {
        if (this.requestId > 0) {
          this.emit({ type: "time", currentTime: media.currentTime, duration: media.duration || 0 });
        }
      });
      media.addEventListener("canplay", () => {
        if (this.requestId > 0 && this.status === "loading") this.setStatus("paused");
      });
      media.addEventListener("playing", () => {
        if (this.requestId > 0) this.setStatus("playing");
      });
      media.addEventListener("pause", () => {
        if (this.requestId > 0 && this.status !== "error" && this.status !== "loading") {
          this.setStatus("paused");
        }
      });
      media.addEventListener("waiting", () => {
        if (this.requestId > 0) this.setStatus("buffering");
      });
      media.addEventListener("timeupdate", () => {
        if (this.requestId > 0) {
          this.emit({ type: "time", currentTime: media.currentTime, duration: media.duration || 0 });
        }
      });
      media.addEventListener("ended", () => {
        if (this.requestId > 0) {
          this.setStatus("paused");
          this.emit({ type: "ended" });
        }
      });
      media.addEventListener("error", () => {
        if (this.requestId > 0 && media.getAttribute("src")) {
          this.setStatus("error", media.error?.message || "音频加载失败");
        }
      });
    }
    return this.media;
  }

  async load(
    url: string,
    crossOrigin: "anonymous" | null = null,
    _autoPlay = false,
    _cacheKey?: string,
  ): Promise<void> {
    if (!this.context) this.createGraph();
    if (!this.context) throw new Error("Web Audio 不可用");

    const requestId = ++this.requestId;
    this.fetchController?.abort();
    this.fetchController = null;
    const media = this.ensureMediaElement();
    media.pause();
    if (this.objectUrl) {
      URL.revokeObjectURL(this.objectUrl);
      this.objectUrl = null;
    }
    if (crossOrigin) {
      media.crossOrigin = crossOrigin;
    } else {
      media.removeAttribute("crossorigin");
    }
    this.applyMediaPitch(media);
    this.setStatus("loading");
    this.emit({ type: "source", url });

    let playableUrl = url;
    if (/^https?:\/\//i.test(url)) {
      const target = new URL(url, window.location.href);
      if (target.origin !== window.location.origin && !isTauriRuntime()) {
        playableUrl = `${window.location.origin}/__proxy/audio?target=${encodeURIComponent(url)}`;
      }
    }
    if (requestId !== this.requestId) {
      throw new DOMException("Aborted", "AbortError");
    }
    media.src = playableUrl;
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      let timer = 0;
      const cleanup = () => {
        if (timer) window.clearTimeout(timer);
        media.removeEventListener("canplay", handleCanPlay);
        media.removeEventListener("error", handleError);
      };
      const finish = (callback: () => void) => {
        if (settled) return;
        settled = true;
        cleanup();
        callback();
      };
      const handleCanPlay = () => {
        if (requestId !== this.requestId) {
          finish(() => reject(new DOMException("Aborted", "AbortError")));
          return;
        }
        finish(resolve);
      };
      const handleError = () => {
        if (requestId !== this.requestId) {
          finish(() => reject(new DOMException("Aborted", "AbortError")));
          return;
        }
        finish(() => reject(new Error(media.error?.message || "音频加载失败")));
      };
      timer = window.setTimeout(() => {
        finish(() => reject(new Error("音频加载超时")));
      }, 8000);
      media.addEventListener("canplay", handleCanPlay, { once: true });
      media.addEventListener("error", handleError, { once: true });
      media.load();
    });
  }

  async play(): Promise<void> {
    if (!this.context) this.createGraph();
    if (this.context?.state === "suspended") {
      // 不阻塞 media.play()，避免在移动端异步切歌时挂起等待第二次点击
      void this.context.resume().catch(() => undefined);
    }
    if (!this.media) return;
    try {
      await this.media.play();
      this.setStatus("playing");
    } catch (error) {
      this.setStatus("error", error instanceof Error ? error.message : "播放失败");
    }
  }

  pause(): void {
    this.media?.pause();
    if (this.status === "playing" || this.status === "buffering") this.setStatus("paused");
  }

  seek(time: number): void {
    if (!this.media || !Number.isFinite(time)) return;
    const duration = Number.isFinite(this.media.duration) ? this.media.duration : 0;
    const nextTime = Math.max(0, duration ? Math.min(duration, time) : time);
    this.media.currentTime = nextTime;
    this.emit({ type: "time", currentTime: nextTime, duration });
  }

  async setPlaying(playing: boolean): Promise<void> {
    if (playing) await this.play();
    else this.pause();
  }

  applySettings(settings?: Partial<AudioSettings>): void {
    this.settings = { ...this.settings, ...settings };
    if (
      !this.context ||
      !this.inputGain ||
      !this.master ||
      !this.dryGain ||
      !this.fxGain ||
      !this.compressor ||
      !this.reverbColor ||
      !this.reverbDryGain ||
      !this.reverbWetGain ||
      !this.panner
    ) {
      return;
    }

    const now = this.context.currentTime;
    const volume = this.settings.muted ? 0 : this.settings.volume;
    this.master.gain.setTargetAtTime(volume, now, 0.025);
    this.inputGain.gain.setTargetAtTime(this.settings.inputGain / 100, now, 0.025);
    this.filters.forEach((filter, index) => {
      const gain = (this.settings.eq[index] ?? 0) + (index === 0 ? this.settings.bass : 0);
      filter.gain.setTargetAtTime(gain, now, 0.025);
    });
    this.compressor.threshold.setTargetAtTime(this.settings.loudness ? -14 : -6, now, 0.025);
    this.compressor.ratio.setTargetAtTime(this.settings.loudness ? 3 : 1, now, 0.025);
    this.widthToL?.gain.setTargetAtTime(this.settings.width / 100, now, 0.025);
    this.widthToR?.gain.setTargetAtTime(-this.settings.width / 100, now, 0.025);
    this.reverbDryGain.gain.setTargetAtTime(1, now, 0.04);
    if (this.appliedReverbMode !== this.settings.reverbMode) {
      const mode = getReverbMode(this.settings.reverbMode);
      this.convolver!.buffer = this.createReverbImpulse(this.context, mode);
      this.reverbColor.type = mode.telephone ? "bandpass" : "lowpass";
      this.reverbColor.frequency.setTargetAtTime(mode.telephone ? 1450 : 18000, now, 0.025);
      this.reverbColor.Q.setTargetAtTime(mode.telephone ? 0.72 : 0.7, now, 0.025);
      this.appliedReverbMode = this.settings.reverbMode;
    }
    const wet = this.settings.reverbMode === "none"
      ? 0
      : (this.settings.reverb / 100) * 0.78;
    this.reverbWetGain.gain.setTargetAtTime(wet, now, 0.04);
    this.applyMediaPitch();
    this.syncSurround();
    this.setBypassGains(this.settings.bypass);
  }

  private setBypassGains(bypass: boolean, immediate = false): void {
    if (!this.context || !this.dryGain || !this.fxGain) return;
    const now = this.context.currentTime;
    const dryTarget = bypass ? 1 : 0;
    const fxTarget = bypass ? 0 : 1;
    if (immediate) {
      this.dryGain.gain.setValueAtTime(dryTarget, now);
      this.fxGain.gain.setValueAtTime(fxTarget, now);
      return;
    }
    this.dryGain.gain.cancelScheduledValues(now);
    this.fxGain.gain.cancelScheduledValues(now);
    this.dryGain.gain.setValueAtTime(this.dryGain.gain.value, now);
    this.fxGain.gain.setValueAtTime(this.fxGain.gain.value, now);
    this.dryGain.gain.linearRampToValueAtTime(dryTarget, now + 0.008);
    this.fxGain.gain.linearRampToValueAtTime(fxTarget, now + 0.008);
  }

  async loadFile(file: File): Promise<void> {
    const url = URL.createObjectURL(file);
    await this.load(url, null);
  }

  async getCachedPath(_cacheKey: string): Promise<string | null> {
    return null;
  }

  async loadLocalPath(path: string, autoPlay = false): Promise<void> {
    await this.load(path, null, autoPlay);
  }

  setQueue(_items: NativeQueueItem[], _currentIndex: number, _playMode: string): void {}

  updateQueueItemUrl(_trackId: string, _url: string, _cacheKey?: string): void {}

  async getSnapshot(): Promise<PlayerEngineSnapshot | null> {
    if (!this.media) return null;
    const duration = Number.isFinite(this.media.duration) ? this.media.duration : 0;
    const current = Number.isFinite(this.media.currentTime) ? this.media.currentTime : 0;
    return {
      status: this.media.ended ? "ended" : this.status,
      currentMs: Math.round(current * 1000),
      durationMs: duration > 0 ? Math.round(duration * 1000) : null,
      bufferedMs: Math.round(duration * 1000),
    };
  }
}

class TauriAudioEngine {
  private listeners = new Set<EventListener>();
  private status: PlaybackStatus = "idle";
  private effects = {
    eq: Array(EQ_FREQUENCIES.length).fill(0),
    bass: 0,
    width: 0,
    loudness: true,
    reverb: 0,
    reverbMode: "none" as ReverbMode,
    inputGain: 100,
    pitch: 1,
    surroundEnabled: false,
    surroundSpeed: 50,
    surroundRadius: 5,
    bypass: false,
  };

  subscribe(listener: EventListener): () => void {
    this.listeners.add(listener);
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void listen<NativePlayerEvent>("player://event", ({ payload }) => {
      if (disposed) return;
      if (payload.type === "status") {
        this.status = payload.status;
        this.emit({
          type: "status",
          status: payload.status,
          error: payload.error ?? undefined,
        });
      } else if (payload.type === "position") {
        const currentSeconds = Number(payload.currentMs) / 1000;
        const durationSeconds = Number(payload.durationMs ?? 0) / 1000;
        this.emit({
          type: "time",
          currentTime: Number.isFinite(currentSeconds) ? currentSeconds : 0,
          duration: Number.isFinite(durationSeconds) ? durationSeconds : 0,
        });
      } else if (payload.type === "ended") {
        this.status = "ended";
        this.emit({ type: "status", status: "ended" });
        this.emit({ type: "ended" });
      } else if (payload.type === "trackChanged") {
        this.status = "loading";
        this.emit({
          type: "trackChanged",
          trackId: payload.trackId,
          index: payload.index,
          durationMs: Number(payload.durationMs) || 0,
        });
      } else if (payload.type === "error") {
        this.status = "error";
        this.emit({ type: "status", status: "error", error: payload.message });
      }
    }).then((fn) => {
      if (disposed) fn();
      else unlisten = fn;
    });
    return () => {
      disposed = true;
      this.listeners.delete(listener);
      unlisten?.();
    };
  }

  getStatus(): PlaybackStatus {
    return this.status;
  }

  private emit(event: AudioEngineEvent): void {
    this.listeners.forEach((listener) => listener(event));
  }

  async ensureStarted(): Promise<void> {}

  async load(
    url: string,
    _crossOrigin: "anonymous" | null = null,
    autoPlay = false,
    cacheKey?: string,
  ): Promise<void> {
    const absoluteUrl = new URL(url, window.location.href).href;
    this.status = "loading";
    this.emit({ type: "source", url: absoluteUrl });
    this.emit({ type: "status", status: "loading" });
    if (isPageResource(absoluteUrl)) {
      const assetPath = new URL(absoluteUrl).pathname;
      try {
        await invoke("player_load_asset", { path: assetPath, autoPlay });
        return;
      } catch {
        // 开发模式下 Vite 资源未打入二进制包：HTTP 资源直接走原生流式加载，无需整首读入内存
        if (/^https?:\/\//i.test(absoluteUrl)) {
          await invoke("player_load", {
            source: { kind: "url", url: absoluteUrl, headers: {}, cache_key: null },
            autoPlay,
          });
          return;
        }
      }
    }
    if (absoluteUrl.startsWith("blob:") || isPageResource(absoluteUrl)) {
      const response = await fetch(absoluteUrl);
      if (!response.ok) throw new Error(`本地音频资源读取失败: ${response.status}`);
      const bytes = new Uint8Array(await response.arrayBuffer());
      await invoke("player_load_bytes", bytes);
      if (autoPlay) {
        await invoke("player_play");
      }
      return;
    }
    await invoke("player_load", {
      source: {
        kind: "url",
        url: absoluteUrl,
        headers: {},
        cache_key: cacheKey ?? null,
      },
      autoPlay,
    });
  }

  async getCachedPath(cacheKey: string): Promise<string | null> {
    if (!cacheKey) return null;
    try {
      const path = await invoke<string | null>("player_get_cached_audio", { cacheKey });
      return path || null;
    } catch {
      return null;
    }
  }

  async loadLocalPath(path: string, autoPlay = false): Promise<void> {
    this.status = "loading";
    this.emit({ type: "source", url: path });
    this.emit({ type: "status", status: "loading" });
    await invoke("player_load", {
      source: { kind: "path", path },
      autoPlay,
    });
  }

  setQueue(items: NativeQueueItem[], currentIndex: number, playMode: string): void {
    void invoke("player_set_queue", {
      items,
      currentIndex,
      playMode,
    }).catch(() => undefined);
  }

  updateQueueItemUrl(trackId: string, url: string, cacheKey?: string): void {
    if (!url) return;
    void invoke("player_update_queue_item_url", {
      trackId,
      url,
      cacheKey: cacheKey ?? null,
    }).catch(() => undefined);
  }

  async play(): Promise<void> {
    try {
      await invoke("player_play");
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.status = "error";
      this.emit({ type: "status", status: "error", error: message });
      throw error;
    }
  }

  pause(): Promise<void> {
    return invoke("player_pause")
      .then(() => undefined)
      .catch(() => undefined);
  }

  seek(time: number): void {
    if (!Number.isFinite(time)) return;
    const positionMs = Math.max(0, Math.round(time * 1000));
    void invoke("player_seek", { positionMs });
    const bridge = (window as typeof window & {
      MoshengAndroidMedia?: { notifySeek?: (positionMs: number) => void };
    }).MoshengAndroidMedia;
    try {
      bridge?.notifySeek?.(positionMs);
    } catch {
      // 忽略桥接异常
    }
  }

  async setPlaying(playing: boolean): Promise<void> {
    if (playing) await this.play();
    else this.pause();
  }

  applySettings(settings?: Partial<AudioSettings>): void {
    if (!settings) return;
    if (settings.volume !== undefined || settings.muted !== undefined) {
      const volume = settings.muted ? 0 : settings.volume ?? 1.0;
      void invoke("player_set_volume", { volume });
    }
    if (settings.pitch !== undefined) {
      void invoke("player_set_playback_rate", {
        rate: Math.min(1.5, Math.max(0.5, settings.pitch)),
      });
    }
    this.effects = {
      ...this.effects,
      ...(settings.eq ? { eq: settings.eq } : {}),
      ...(settings.bass !== undefined ? { bass: settings.bass } : {}),
      ...(settings.width !== undefined ? { width: settings.width } : {}),
      ...(settings.loudness !== undefined ? { loudness: settings.loudness } : {}),
      ...(settings.reverb !== undefined ? { reverb: settings.reverb } : {}),
      ...(settings.reverbMode !== undefined ? { reverbMode: settings.reverbMode } : {}),
      ...(settings.inputGain !== undefined ? { inputGain: settings.inputGain } : {}),
      ...(settings.pitch !== undefined ? { pitch: settings.pitch } : {}),
      ...(settings.surroundEnabled !== undefined ? { surroundEnabled: settings.surroundEnabled } : {}),
      ...(settings.surroundSpeed !== undefined ? { surroundSpeed: settings.surroundSpeed } : {}),
      ...(settings.surroundRadius !== undefined ? { surroundRadius: settings.surroundRadius } : {}),
      ...(settings.bypass !== undefined ? { bypass: settings.bypass } : {}),
    };
    void invoke("player_apply_effects", {
      effects: {
        ...this.effects,
        inputGain: this.effects.inputGain / 100,
      },
    });
  }

  async loadFile(file: File): Promise<void> {
    const bytes = new Uint8Array(await file.arrayBuffer());
    this.status = "loading";
    this.emit({ type: "status", status: "loading" });
    await invoke("player_load_bytes", bytes);
  }

  async getSnapshot(): Promise<PlayerEngineSnapshot | null> {
    try {
      return await invoke<PlayerEngineSnapshot>("player_snapshot");
    } catch {
      return null;
    }
  }
}

const browserAudioEngine = new BrowserAudioEngine();
const tauriAudioEngine = new TauriAudioEngine();

// 所有 Tauri 端（macOS / Windows / Linux / Android）统一使用原生 Rust(symphonia + cpal/oboe) 音频内核，避免 WebView 后台卡顿
export const audioEngine: BrowserAudioEngine | TauriAudioEngine = isTauriRuntime()
  ? tauriAudioEngine
  : browserAudioEngine;

if (typeof window !== "undefined" && ["localhost", "127.0.0.1"].includes(window.location.hostname)) {
  (window as typeof window & { __moshengAudioEngine?: BrowserAudioEngine | TauriAudioEngine }).__moshengAudioEngine =
    audioEngine;
}
