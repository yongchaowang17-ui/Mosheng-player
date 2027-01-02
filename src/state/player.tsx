import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  type Dispatch,
  type ReactNode,
} from "react";
import { persistTracks, TRACKS } from "../data/tracks";
import { findDownloadedFilePath, loadDownloadHistory } from "../lib/downloadHistory";
import { isTauriRuntime, request as httpRequest } from "../lib/http";
import { addListeningSeconds, incrementListeningPlays } from "../lib/listeningStats";
import { loadPreferredQuality } from "../lib/playbackPrefs";
import { audioEngine, EQ_FREQUENCIES } from "../lib/audioEngine";
import { loadLxSource } from "../lib/lxSourceRuntime";
import { EQ_PRESETS, REVERB_MODES, type ReverbMode } from "../lib/soundEffects";
import {
  CacheSourceProvider,
  LocalSourceProvider,
  RemoteSourceProvider,
  ScriptSourceProvider,
  SourceKernel,
} from "../lib/sourceResolver";
import { parseTime } from "../lib/color";
import type { PlayMode, PlayerAction, PlayerState, SoundState, SourceConfig, Track, View } from "../types";

const DEFAULT_SOUND: SoundState = {
  volume: 1.0,
  previousVolume: 1.0,
  muted: false,
  eqOpen: false,
  bypass: false,
  preset: "原声",
  eq: Array(EQ_FREQUENCIES.length).fill(0),
  bass: 0,
  width: 0,
  loudness: false,
  reverb: 0,
  reverbMode: "none",
  inputGain: 100,
  pitch: 1,
  surroundEnabled: false,
  surroundSpeed: 50,
  surroundRadius: 5,
  customEqPresets: [],
};

const SOUND_STORAGE_KEY = "mosheng.sound-settings.v1";
const SOURCE_STORAGE_KEY = "mosheng.sources.v1";
const LEGACY_BUILTIN_SOURCE_IDS = new Set([
  "script-official",
  "script-jiexiang",
  "script-wuming",
  "script-xinglan",
  "script-hei-music",
]);

function loadSoundSettings(): SoundState {
  if (typeof window === "undefined") return DEFAULT_SOUND;
  try {
    const raw = window.localStorage.getItem(SOUND_STORAGE_KEY);
    if (!raw) return DEFAULT_SOUND;
    const saved = JSON.parse(raw) as Partial<SoundState>;
    const reverbMode = REVERB_MODES.some((mode) => mode.id === saved.reverbMode)
      ? saved.reverbMode!
      : DEFAULT_SOUND.reverbMode;
    const savedInputGain = Number(saved.inputGain);
    const savedPitch = Number(saved.pitch);
    const savedSpeed = Number(saved.surroundSpeed);
    const savedRadius = Number(saved.surroundRadius);
    const savedVolume = Number(saved.volume);
    const normalizedVolume = Number.isFinite(savedVolume)
      ? Math.abs(savedVolume - 0.68) < 0.001
        ? 1.0
        : Math.min(1, Math.max(0, savedVolume))
      : DEFAULT_SOUND.volume;
    const savedPrevVolume = Number(saved.previousVolume);
    const normalizedPrevVolume = Number.isFinite(savedPrevVolume)
      ? Math.abs(savedPrevVolume - 0.68) < 0.001
        ? 1.0
        : Math.min(1, Math.max(0, savedPrevVolume))
      : DEFAULT_SOUND.previousVolume;
    return {
      ...DEFAULT_SOUND,
      ...saved,
      volume: normalizedVolume,
      previousVolume: normalizedPrevVolume,
      eqOpen: false,
      eq: Array.isArray(saved.eq) && saved.eq.length === EQ_FREQUENCIES.length
        ? saved.eq.map((value) => Math.min(15, Math.max(-15, Number(value) || 0)))
        : [...DEFAULT_SOUND.eq],
      reverbMode,
      reverb: Math.min(100, Math.max(0, Number(saved.reverb) || 0)),
      inputGain: Number.isFinite(savedInputGain)
        ? Math.min(200, Math.max(0, savedInputGain))
        : DEFAULT_SOUND.inputGain,
      pitch: Number.isFinite(savedPitch)
        ? Math.min(1.5, Math.max(0.5, savedPitch))
        : DEFAULT_SOUND.pitch,
      surroundSpeed: Number.isFinite(savedSpeed)
        ? Math.min(100, Math.max(20, savedSpeed))
        : DEFAULT_SOUND.surroundSpeed,
      surroundRadius: Number.isFinite(savedRadius)
        ? Math.min(30, Math.max(1, savedRadius))
        : DEFAULT_SOUND.surroundRadius,
      customEqPresets: Array.isArray(saved.customEqPresets) ? saved.customEqPresets : [],
    };
  } catch {
    return DEFAULT_SOUND;
  }
}

function loadSources(): SourceConfig[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(SOURCE_STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((source): source is SourceConfig => {
      if (!source || typeof source !== "object") return false;
      const candidate = source as SourceConfig;
      return !LEGACY_BUILTIN_SOURCE_IDS.has(candidate.id)
        && !candidate.scriptUrl?.startsWith("/sources/");
    });
  } catch {
    return [];
  }
}

function loadLibrary() {
  if (typeof window === "undefined") {
    return { playHistory: [], favorites: [], customLists: [], currentTrackId: null as string | null };
  }
  try {
    const raw = window.localStorage.getItem("mosheng.library.v1");
    if (!raw) {
      return { playHistory: [], favorites: [], customLists: [], currentTrackId: null as string | null };
    }
    const saved = JSON.parse(raw) as {
      playHistory?: string[];
      favorites?: string[];
      customLists?: PlayerState["customLists"];
      currentTrackId?: string | null;
    };
    return {
      playHistory: Array.isArray(saved.playHistory) ? saved.playHistory : [],
      favorites: Array.isArray(saved.favorites) ? saved.favorites : [],
      customLists: Array.isArray(saved.customLists) ? saved.customLists : [],
      currentTrackId: typeof saved.currentTrackId === "string" ? saved.currentTrackId : null,
    };
  } catch {
    return { playHistory: [], favorites: [], customLists: [], currentTrackId: null as string | null };
  }
}

const PLAY_MODE_ORDER: PlayMode[] = ["repeat-all", "repeat-one", "shuffle", "order"];
const RESUME_STORAGE_KEY = "mosheng.resume.v1";

function loadResumePosition(trackId: string | undefined): number {
  if (typeof window === "undefined" || !trackId) return 0;
  try {
    const raw = window.localStorage.getItem(RESUME_STORAGE_KEY);
    if (!raw) return 0;
    const saved = JSON.parse(raw) as { trackId?: string; elapsed?: number };
    if (saved.trackId === trackId && Number.isFinite(saved.elapsed) && (saved.elapsed ?? 0) > 1) {
      return Math.max(0, saved.elapsed!);
    }
  } catch {
    // ignore
  }
  return 0;
}

function saveResumePosition(trackId: string, elapsed: number): void {
  if (typeof window === "undefined" || !trackId) return;
  try {
    window.localStorage.setItem(
      RESUME_STORAGE_KEY,
      JSON.stringify({ trackId, elapsed: Math.max(0, Math.floor(elapsed)) }),
    );
  } catch {
    // ignore
  }
}

function loadPlayMode(): PlayMode {
  if (typeof window === "undefined") return "repeat-all";
  try {
    const raw = window.localStorage.getItem("mosheng.play-mode.v1");
    if (raw && PLAY_MODE_ORDER.includes(raw as PlayMode)) return raw as PlayMode;
  } catch {
    // ignore
  }
  return "repeat-all";
}

const initialLibrary = loadLibrary();
const restoredIndex = initialLibrary.currentTrackId
  ? TRACKS.findIndex((track) => track.id === initialLibrary.currentTrackId)
  : -1;
const initialIndex = restoredIndex >= 0 ? restoredIndex : 0;
const initialTrack = TRACKS[initialIndex];
const initialResumeElapsed = loadResumePosition(initialTrack?.id);

const initialState: PlayerState = {
  view: "home",
  previousView: "home",
  currentIndex: initialIndex,
  isPlaying: false,
  isLiked: initialTrack ? initialLibrary.favorites.includes(initialTrack.id) : false,
  playMode: loadPlayMode(),
  isLocalFallback: false,
  query: "",
  queueOpen: false,
  elapsed: initialResumeElapsed,
  audioDuration: 0,
  playbackStatus: "idle",
  playbackError: null,
  reloadNonce: 0,
  forceRefresh: false,
  sourceUrl: null,
  activePlatform: "wy",
  selectedArtist: null,
  sources: loadSources(),
  playHistory: initialLibrary.playHistory,
  favorites: initialLibrary.favorites,
  customLists: initialLibrary.customLists,
  sound: loadSoundSettings(),
  toast: null,
};

function clampIndex(index: number): number {
  return Math.min(TRACKS.length - 1, Math.max(0, index));
}

function trackAt(index: number): Track {
  return TRACKS[clampIndex(index)];
}

function reducer(state: PlayerState, action: PlayerAction): PlayerState {
  switch (action.type) {
    case "setView":
      if (action.view === state.view) return state;
      return {
        ...state,
        previousView: state.view !== "flow" && state.view !== "detail" ? state.view : state.previousView,
        view: action.view,
      };
    case "selectTrack": {
      const index = clampIndex(action.index);
      const track = trackAt(index);
      return {
        ...state,
        currentIndex: index,
        elapsed: 0,
        audioDuration: 0,
        playbackStatus: "loading",
        playbackError: null,
        forceRefresh: false,
        sourceUrl: null,
        isPlaying: action.autoPlay ?? true,
        isLiked: state.favorites.includes(track.id),
        playHistory: [track.id, ...state.playHistory.filter((id) => id !== track.id)].slice(0, 50),
      };
    }
    case "syncNativeTrack": {
      const index = clampIndex(action.index);
      const track = trackAt(index);
      return {
        ...state,
        currentIndex: index,
        elapsed: 0,
        audioDuration: 0,
        playbackStatus: "playing",
        playbackError: null,
        forceRefresh: false,
        isPlaying: true,
        isLiked: state.favorites.includes(track.id),
        playHistory: [track.id, ...state.playHistory.filter((id) => id !== track.id)].slice(0, 50),
      };
    }
    case "syncPlayingFlag":
      return {
        ...state,
        isPlaying: action.isPlaying,
        playbackStatus: action.isPlaying ? "playing" : "paused",
      };
    case "nextTrack": {
      if (action.fromEnded && state.playMode === "repeat-one") {
        return {
          ...state,
          elapsed: 0,
          playbackStatus: "loading",
          playbackError: null,
          isPlaying: true,
          reloadNonce: state.reloadNonce + 1,
          forceRefresh: false,
        };
      }
      if (action.fromEnded && state.playMode === "order" && state.currentIndex >= TRACKS.length - 1) {
        return {
          ...state,
          isPlaying: false,
          playbackStatus: "ended",
        };
      }
      let nextIndex = (state.currentIndex + 1) % TRACKS.length;
      if (state.playMode === "shuffle" && TRACKS.length > 1) {
        do {
          nextIndex = Math.floor(Math.random() * TRACKS.length);
        } while (nextIndex === state.currentIndex);
      }
      return reducer(state, {
        type: "selectTrack",
        index: nextIndex,
        autoPlay: action.autoPlay ?? state.isPlaying,
      });
    }
    case "prevTrack": {
      let prevIndex = (state.currentIndex - 1 + TRACKS.length) % TRACKS.length;
      if (state.playMode === "shuffle" && TRACKS.length > 1) {
        do {
          prevIndex = Math.floor(Math.random() * TRACKS.length);
        } while (prevIndex === state.currentIndex);
      }
      return reducer(state, {
        type: "selectTrack",
        index: prevIndex,
        autoPlay: action.autoPlay ?? state.isPlaying,
      });
    }
    case "cyclePlayMode": {
      const currentIdx = PLAY_MODE_ORDER.indexOf(state.playMode);
      const nextMode = PLAY_MODE_ORDER[(currentIdx + 1) % PLAY_MODE_ORDER.length];
      return { ...state, playMode: nextMode };
    }
    case "setPlayMode":
      return { ...state, playMode: action.mode };
    case "retryTrack":
      return {
        ...state,
        elapsed: 0,
        playbackStatus: action.refreshSource ? "sourceRefreshing" : "loading",
        playbackError: null,
        isPlaying: true,
        reloadNonce: state.reloadNonce + 1,
        forceRefresh: Boolean(action.refreshSource),
      };
    case "togglePlay":
      if (state.playbackStatus === "error") {
        return {
          ...state,
          elapsed: 0,
          playbackStatus: "loading",
          playbackError: null,
          isPlaying: true,
          reloadNonce: state.reloadNonce + 1,
        };
      }
      return { ...state, isPlaying: !state.isPlaying };
    case "toggleLike": {
      const currentId = trackAt(state.currentIndex).id;
      const liked = !state.favorites.includes(currentId);
      return {
        ...state,
        isLiked: liked,
        favorites: liked
          ? [currentId, ...state.favorites]
          : state.favorites.filter((id) => id !== currentId),
      };
    }
    case "toggleMode":
      return { ...state, isLocalFallback: !state.isLocalFallback };
    case "setQuery":
      return { ...state, query: action.query };
    case "toggleQueue":
      return { ...state, queueOpen: action.open ?? !state.queueOpen };
    case "setVolume": {
      const volume = Math.min(1, Math.max(0, action.volume));
      return {
        ...state,
        sound: {
          ...state.sound,
          volume,
          previousVolume: volume > 0 ? volume : state.sound.previousVolume,
          muted: volume === 0 ? false : state.sound.muted,
        },
      };
    }
    case "toggleMute": {
      const muted = !state.sound.muted;
      return {
        ...state,
        sound: {
          ...state.sound,
          muted,
          volume: muted ? 0 : state.sound.previousVolume || 1.0,
        },
      };
    }
    case "toggleEq":
      return { ...state, sound: { ...state.sound, eqOpen: !state.sound.eqOpen } };
    case "toggleBypass":
      return { ...state, sound: { ...state.sound, bypass: !state.sound.bypass } };
    case "setPreset": {
      const builtin = EQ_PRESETS.find((preset) => preset.name === action.preset);
      const custom = state.sound.customEqPresets.find((preset) => preset.name === action.preset);
      const values = builtin?.values ?? custom?.values ?? state.sound.eq;
      return {
        ...state,
        sound: { ...state.sound, bypass: false, preset: action.preset, eq: [...values] },
      };
    }
    case "setEqBand": {
      const eq = [...state.sound.eq];
      eq[action.index] = Math.min(15, Math.max(-15, action.value));
      return { ...state, sound: { ...state.sound, bypass: false, preset: "自定义", eq } };
    }
    case "resetEq":
      return {
        ...state,
        sound: { ...state.sound, bypass: false, preset: "原声", eq: Array(EQ_FREQUENCIES.length).fill(0) },
      };
    case "setBass":
      return { ...state, sound: { ...state.sound, bypass: false, bass: Math.min(12, Math.max(-12, action.value)) } };
    case "setWidth":
      return { ...state, sound: { ...state.sound, bypass: false, width: Math.min(100, Math.max(-100, action.value)) } };
    case "toggleLoudness":
      return { ...state, sound: { ...state.sound, bypass: false, loudness: !state.sound.loudness } };
    case "setReverb":
      return { ...state, sound: { ...state.sound, bypass: false, reverb: Math.min(100, Math.max(0, action.value)) } };
    case "setReverbMode": {
      const mode = REVERB_MODES.find((item) => item.id === action.mode);
      return {
        ...state,
        sound: {
          ...state.sound,
          bypass: false,
          reverbMode: action.mode,
          reverb: mode ? mode.wet : 0,
        },
      };
    }
    case "setInputGain":
      return { ...state, sound: { ...state.sound, bypass: false, inputGain: Math.min(200, Math.max(0, action.value)) } };
    case "setPitch":
      return { ...state, sound: { ...state.sound, bypass: false, pitch: Math.min(1.5, Math.max(0.5, action.value)) } };
    case "toggleSurround":
      return { ...state, sound: { ...state.sound, bypass: false, surroundEnabled: !state.sound.surroundEnabled } };
    case "setSurroundSpeed":
      return {
        ...state,
        sound: { ...state.sound, bypass: false, surroundSpeed: Math.min(100, Math.max(20, action.value)) },
      };
    case "setSurroundRadius":
      return {
        ...state,
        sound: { ...state.sound, bypass: false, surroundRadius: Math.min(30, Math.max(1, action.value)) },
      };
    case "saveEqPreset": {
      const name = action.name.trim() || `自定义 ${state.sound.customEqPresets.length + 1}`;
      const preset = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        name,
        values: [...state.sound.eq],
      };
      return {
        ...state,
        sound: {
          ...state.sound,
          preset: name,
          customEqPresets: [...state.sound.customEqPresets, preset].slice(-31),
        },
      };
    }
    case "removeEqPreset":
      return {
        ...state,
        sound: {
          ...state.sound,
          customEqPresets: state.sound.customEqPresets.filter((preset) => preset.id !== action.id),
          preset: state.sound.preset === state.sound.customEqPresets.find((preset) => preset.id === action.id)?.name
            ? "自定义"
            : state.sound.preset,
        },
      };
    case "setElapsed": {
      const duration = state.audioDuration || parseTime(trackAt(state.currentIndex).duration);
      return { ...state, elapsed: Math.min(duration, Math.max(0, action.elapsed)) };
    }
    case "setPlaybackStatus":
      return {
        ...state,
        playbackStatus: action.status,
        playbackError: action.status === "error" ? action.error ?? "播放失败" : null,
        isPlaying: action.status === "error" ? false : state.isPlaying,
      };
    case "setPlaybackTime": {
      const currentTime = Math.max(0, Number.isFinite(action.currentTime) ? action.currentTime : 0);
      const duration = Math.max(0, Number.isFinite(action.duration) ? action.duration : 0);
      // 进度与时长无明显变化时跳过状态更新，避免无意义的全树重渲染与耗电
      if (Math.abs(state.elapsed - currentTime) < 0.18 && Math.abs(state.audioDuration - duration) < 0.1) {
        return state;
      }
      return {
        ...state,
        elapsed: currentTime,
        audioDuration: duration,
      };
    }
    case "setSourceUrl":
      return { ...state, sourceUrl: action.url };
    case "setActivePlatform":
      return { ...state, activePlatform: action.platform };
    case "setArtist":
      return { ...state, selectedArtist: action.artist };
    case "setSources":
      return { ...state, sources: action.sources };
    case "addSource":
      return { ...state, sources: [...state.sources, action.source] };
    case "upsertSources": {
      const next = [...state.sources];
      for (const incoming of action.sources) {
        const existingIndex = next.findIndex((item) => item.id === incoming.id);
        if (existingIndex >= 0) next[existingIndex] = incoming;
        else next.push(incoming);
      }
      return { ...state, sources: next };
    }
    case "setAllSourcesEnabled":
      return {
        ...state,
        sources: state.sources.map((source) => ({ ...source, enabled: action.enabled })),
      };
    case "removeSource":
      return { ...state, sources: state.sources.filter((source) => source.id !== action.id) };
    case "toggleSource":
      return {
        ...state,
        sources: state.sources.map((source) =>
          source.id === action.id ? { ...source, enabled: !source.enabled } : source,
        ),
      };
    case "toggleFavorite": {
      const liked = !state.favorites.includes(action.trackId);
      const currentId = trackAt(state.currentIndex).id;
      return {
        ...state,
        isLiked: action.trackId === currentId ? liked : state.isLiked,
        favorites: liked
          ? [action.trackId, ...state.favorites]
          : state.favorites.filter((id) => id !== action.trackId),
      };
    }
    case "addFavorites": {
      const existing = new Set(state.favorites);
      const toAdd = action.trackIds.filter((id) => !existing.has(id));
      if (!toAdd.length) return state;
      const currentId = trackAt(state.currentIndex).id;
      const favorites = [...toAdd, ...state.favorites];
      return {
        ...state,
        isLiked: favorites.includes(currentId),
        favorites,
      };
    }
    case "removeFavorites": {
      const removeSet = new Set(action.trackIds);
      const favorites = state.favorites.filter((id) => !removeSet.has(id));
      const currentId = trackAt(state.currentIndex).id;
      return {
        ...state,
        isLiked: favorites.includes(currentId),
        favorites,
      };
    }
    case "removeHistoryTracks": {
      const removeSet = new Set(action.trackIds);
      return {
        ...state,
        playHistory: state.playHistory.filter((id) => !removeSet.has(id)),
      };
    }
    case "createList":
      return {
        ...state,
        customLists: [
          ...state.customLists,
          {
            id: `list-${Date.now()}`,
            name: action.name.trim() || "新建列表",
            trackIds: action.initialTrackIds ? Array.from(new Set(action.initialTrackIds)) : [],
          },
        ],
      };
    case "removeList":
      return { ...state, customLists: state.customLists.filter((list) => list.id !== action.id) };
    case "addTrackToList":
      return {
        ...state,
        customLists: state.customLists.map((list) =>
          list.id === action.listId && !list.trackIds.includes(action.trackId)
            ? { ...list, trackIds: [...list.trackIds, action.trackId] }
            : list,
        ),
      };
    case "addTracksToList":
      return {
        ...state,
        customLists: state.customLists.map((list) => {
          if (list.id !== action.listId) return list;
          const existing = new Set(list.trackIds);
          const extra = action.trackIds.filter((id) => !existing.has(id));
          return extra.length ? { ...list, trackIds: [...list.trackIds, ...extra] } : list;
        }),
      };
    case "removeTrackFromList":
      return {
        ...state,
        customLists: state.customLists.map((list) =>
          list.id === action.listId
            ? { ...list, trackIds: list.trackIds.filter((id) => id !== action.trackId) }
            : list,
        ),
      };
    case "removeTracksFromList": {
      const removeSet = new Set(action.trackIds);
      return {
        ...state,
        customLists: state.customLists.map((list) =>
          list.id === action.listId
            ? { ...list, trackIds: list.trackIds.filter((id) => !removeSet.has(id)) }
            : list,
        ),
      };
    }
    case "showToast":
      return {
        ...state,
        toast: { message: action.message, key: Date.now() },
      };
    case "hideToast":
      return { ...state, toast: null };
    default:
      return state;
  }
}

type PlayerContextValue = {
  state: PlayerState;
  dispatch: Dispatch<PlayerAction>;
  currentTrack: Track;
  visibleTracks: Track[];
};

const PlayerContext = createContext<PlayerContextValue | null>(null);

export function PlayerProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, initialState);
  const currentTrack = trackAt(state.currentIndex);
  const shouldPlayRef = useRef(state.isPlaying);
  shouldPlayRef.current = state.isPlaying;
  const loadedTrackKeyRef = useRef<string | null>(null);
  const nativeAdoptedTrackIdRef = useRef<string | null>(null);
  const skipNextPlaySyncRef = useRef(false);
  const currentTrackKey = `${currentTrack.id}:${state.reloadNonce}`;
  const currentTrackKeyRef = useRef(currentTrackKey);
  currentTrackKeyRef.current = currentTrackKey;
  const sourceResolver = useMemo(
    () => {
      const remoteProviders = state.sources
        .filter((source) => source.enabled && source.kind !== "local")
        .map(
          (source) => source.kind === "script"
            ? new ScriptSourceProvider(
                { id: source.id, name: source.name, script: source.script, scriptUrl: source.scriptUrl },
                source.priority,
              )
            : new RemoteSourceProvider(source.id, source.priority, async (track, options, signal) => {
              const endpoint = new URL(source.endpoint, window.location.href);
              endpoint.searchParams.set("id", track.id);
              if (options.quality) endpoint.searchParams.set("quality", options.quality);
              const response = await httpRequest(endpoint, {
                signal,
                headers: { Accept: "application/json" },
              });
              if (!response.ok) throw new Error(`${source.name} 返回 ${response.status}`);
              const payload = (await response.json()) as { url?: string; data?: { url?: string } };
              const url = payload.url ?? payload.data?.url;
              if (!url) throw new Error(`${source.name} 未返回可播放 URL`);
              return url;
            }),
        );
      return new SourceKernel(
        [new LocalSourceProvider(), new CacheSourceProvider(), ...remoteProviders],
        { timeoutMs: 12_000 },
      );
    },
    [state.sources],
  );

  const sourceResolverRef = useRef(sourceResolver);
  sourceResolverRef.current = sourceResolver;

  const autoRetryTrackIdRef = useRef<string | null>(null);
  const autoRetryCountRef = useRef(0);
  const consecutiveAutoSkipsRef = useRef(0);
  const pendingOnlineResumeRef = useRef(false);
  const autoRecoveryTimerRef = useRef<number | null>(null);
  const endedHandledRef = useRef<{ key: string; at: number } | null>(null);
  const currentTrackIdRef = useRef(currentTrack.id);
  currentTrackIdRef.current = currentTrack.id;
  const elapsedRef = useRef(state.elapsed);
  elapsedRef.current = state.elapsed;
  const pendingResumeSeekRef = useRef<{ trackKey: string; seconds: number } | null>(
    initialResumeElapsed > 1 && initialTrack
      ? { trackKey: `${initialTrack.id}:0`, seconds: initialResumeElapsed }
      : null,
  );
  const lastSavedResumeAtRef = useRef(0);

  const clearAutoRecoveryTimer = () => {
    if (autoRecoveryTimerRef.current !== null) {
      window.clearTimeout(autoRecoveryTimerRef.current);
      autoRecoveryTimerRef.current = null;
    }
  };

  const triggerEndedOnce = (allowRetry = false) => {
    const key = currentTrackKeyRef.current;
    const now = Date.now();
    const prev = endedHandledRef.current;
    // 防抖 2 秒避免同一首曲目连跳两首；若超过 2 秒仍未切走（例如锁屏时首次 dispatch 被挂起），允许守护再次补切
    if (prev && prev.key === key && (!allowRetry || now - prev.at < 2000)) {
      return;
    }
    endedHandledRef.current = { key, at: now };
    dispatch({ type: "nextTrack", autoPlay: true, fromEnded: true });
  };

  const scheduleWeakNetworkRecovery = (errorMessage: string) => {
    clearAutoRecoveryTimer();
    const trackId = currentTrackIdRef.current;
    if (autoRetryTrackIdRef.current !== trackId) {
      autoRetryTrackIdRef.current = trackId;
      autoRetryCountRef.current = 0;
    }

    // 弱网/熄屏网络抖动时：先自动换源退避重试 2 次（1.5s / 3.5s），再自动跳播下一首（最多连续跳过 3 首），
    // 若仍处于断网状态，标记待网络恢复后自动续播。
    if (autoRetryCountRef.current < 2) {
      autoRetryCountRef.current += 1;
      const attempt = autoRetryCountRef.current;
      const delayMs = attempt === 1 ? 1500 : 3500;
      sourceResolverRef.current.invalidate(trackId);
      dispatch({
        type: "showToast",
        message: `网络波动，${(delayMs / 1000).toFixed(1)} 秒后自动换源重试（${attempt}/2）`,
      });
      autoRecoveryTimerRef.current = window.setTimeout(() => {
        autoRecoveryTimerRef.current = null;
        if (currentTrackIdRef.current !== trackId) return;
        dispatch({ type: "retryTrack", refreshSource: true });
      }, delayMs);
      return;
    }

    if (TRACKS.length > 1 && consecutiveAutoSkipsRef.current < 3) {
      consecutiveAutoSkipsRef.current += 1;
      autoRetryCountRef.current = 0;
      dispatch({
        type: "showToast",
        message: `${errorMessage}，自动切换下一首`,
      });
      autoRecoveryTimerRef.current = window.setTimeout(() => {
        autoRecoveryTimerRef.current = null;
        dispatch({ type: "nextTrack", autoPlay: true });
      }, 800);
      return;
    }

    pendingOnlineResumeRef.current = true;
    dispatch({ type: "setPlaybackStatus", status: "error", error: errorMessage });
    dispatch({ type: "showToast", message: `${errorMessage}，网络恢复后将自动续播` });
  };

  // 应用启动或导入/启用音源脚本后，立即后台静默预热初始化，避免首次点播才初始化导致概率失败
  useEffect(() => {
    const enabledScripts = state.sources.filter(
      (source) => source.enabled && source.kind === "script" && (source.script || source.scriptUrl),
    );
    if (!enabledScripts.length) return;
    void Promise.allSettled(
      enabledScripts.map((source) =>
        loadLxSource({
          id: source.id,
          name: source.name,
          script: source.script,
          scriptUrl: source.scriptUrl,
        }),
      ),
    );
  }, [state.sources]);

  useEffect(() => {
    return audioEngine.subscribe((event) => {
      const isCurrentLoaded = loadedTrackKeyRef.current === currentTrackKeyRef.current;
      if (event.type === "status") {
        // 切歌或重新解析期间忽略上一首曲目滞后到达的 paused 状态，避免覆盖 loading/sourceRefreshing
        if (!isCurrentLoaded && event.status === "paused") return;
        if (event.status === "playing") {
          clearAutoRecoveryTimer();
          autoRetryCountRef.current = 0;
          consecutiveAutoSkipsRef.current = 0;
          pendingOnlineResumeRef.current = false;
        }
        if (event.status === "error" && shouldPlayRef.current) {
          scheduleWeakNetworkRecovery(event.error || "音频流中断");
          return;
        }
        dispatch({ type: "setPlaybackStatus", status: event.status, error: event.error ?? null });
        if (event.status === "error" && event.error) {
          dispatch({ type: "showToast", message: event.error });
        }
      } else if (event.type === "time") {
        if (!isCurrentLoaded) return;
        dispatch({ type: "setPlaybackTime", currentTime: event.currentTime, duration: event.duration });
      } else if (event.type === "source") {
        dispatch({ type: "setSourceUrl", url: event.url });
      } else if (event.type === "ended") {
        if (!isCurrentLoaded) return;
        triggerEndedOnce();
      } else if (event.type === "trackChanged") {
        const idx = TRACKS.findIndex((item) => item.id === event.trackId);
        const targetIndex = idx >= 0 ? idx : event.index;
        const targetTrack = TRACKS[targetIndex];
        if (!targetTrack) return;
        nativeAdoptedTrackIdRef.current = targetTrack.id;
        skipNextPlaySyncRef.current = true;
        dispatch({ type: "syncNativeTrack", index: targetIndex });
      }
    });
  }, []);

  // 将当前播放队列实时同步给 Rust 原生层，保证锁屏/后台状态栏切歌和播完自动下一首完全不依赖 WebView
  useEffect(() => {
    if (!isTauriRuntime()) return;
    const quality = loadPreferredQuality();
    const items = TRACKS.map((track) => {
      const isOnline = Boolean(track.sourceId && track.musicInfo);
      const downloadedPath = findDownloadedFilePath(track.id);
      const directUrl = downloadedPath ?? (track.audioUrl && /^https?:\/\/|^file:\/\//i.test(track.audioUrl) ? track.audioUrl : null);
      return {
        id: track.id,
        title: track.title,
        artist: track.artist,
        album: track.album || "墨声 Mosheng",
        artworkUrl: track.imageUrl || "",
        durationMs: Math.round(parseTime(track.duration) * 1000),
        url: directUrl,
        cacheKey: isOnline ? `${track.id}:${quality}` : null,
      };
    });
    audioEngine.setQueue(items, state.currentIndex, state.playMode);
  }, [state.currentIndex, state.playMode, state.playHistory.length, state.favorites.length]);

  // 网络恢复（如走出电梯/切换 Wi-Fi 4G/5G 后）自动续播因断网失败的曲目
  useEffect(() => {
    const handleOnline = () => {
      if (!pendingOnlineResumeRef.current) return;
      pendingOnlineResumeRef.current = false;
      autoRetryCountRef.current = 0;
      consecutiveAutoSkipsRef.current = 0;
      sourceResolverRef.current.invalidate(currentTrackIdRef.current);
      dispatch({ type: "retryTrack", refreshSource: true });
    };
    window.addEventListener("online", handleOnline);
    return () => {
      window.removeEventListener("online", handleOnline);
      clearAutoRecoveryTimer();
    };
  }, []);

  useEffect(() => {
    // 只有当前曲目已经完成加载后，才直接切换播放/暂停；
    // 避免切歌加载过程中把上一首旧音频闪播出来。
    if (loadedTrackKeyRef.current !== currentTrackKey) return;
    if (skipNextPlaySyncRef.current) {
      skipNextPlaySyncRef.current = false;
      return;
    }
    void audioEngine.setPlaying(state.isPlaying);
  }, [currentTrackKey, state.isPlaying]);

  const forceRefreshRef = useRef(state.forceRefresh);
  forceRefreshRef.current = state.forceRefresh;

  useEffect(() => {
    if (nativeAdoptedTrackIdRef.current === currentTrack.id) {
      // Rust 原生层已在锁屏/后台无缝切歌开播，前端只需接管同步状态，不重复 load
      nativeAdoptedTrackIdRef.current = null;
      loadedTrackKeyRef.current = currentTrackKey;
      return;
    }
    const controller = new AbortController();
    let cancelled = false;
    clearAutoRecoveryTimer();
    loadedTrackKeyRef.current = null;
    if (autoRetryTrackIdRef.current !== currentTrack.id) {
      autoRetryTrackIdRef.current = currentTrack.id;
      autoRetryCountRef.current = 0;
    }
    dispatch({
      type: "setPlaybackStatus",
      status: forceRefreshRef.current ? "sourceRefreshing" : "loading",
    });

    void Promise.resolve(audioEngine.pause())
      .then(async () => {
        if (cancelled) return;
        const quality = loadPreferredQuality();
        const isOnlineTrack = Boolean(currentTrack.sourceId && currentTrack.musicInfo);
        const cacheKey = isOnlineTrack ? `${currentTrack.id}:${quality}` : undefined;
        const autoPlay = shouldPlayRef.current;

        // 优先命中本地已下载文件或持久化磁盘缓存：零音源解析、零网络拉取，直接流式秒播
        if (!forceRefreshRef.current && isTauriRuntime()) {
          const downloadedPath = findDownloadedFilePath(currentTrack.id);
          const cachedPath = downloadedPath ?? (cacheKey ? await audioEngine.getCachedPath(cacheKey) : null);
          if (cancelled) return;
          if (cachedPath) {
            try {
              await audioEngine.loadLocalPath(cachedPath, autoPlay);
              if (cancelled) return;
              loadedTrackKeyRef.current = currentTrackKey;
              const pendingSeek = pendingResumeSeekRef.current;
              if (pendingSeek && pendingSeek.trackKey === currentTrackKey) {
                pendingResumeSeekRef.current = null;
                audioEngine.seek(pendingSeek.seconds);
              }
              if (!shouldPlayRef.current) {
                if (autoPlay) await audioEngine.pause();
                dispatch({ type: "setPlaybackStatus", status: "paused" });
              }
              return;
            } catch {
              // 本地缓存/下载文件可能已被用户手动删除，无缝回退到网络源
            }
          }
        }

        const source = await sourceResolverRef.current.resolve(
          currentTrack,
          { quality, isRefresh: forceRefreshRef.current },
          controller.signal,
        );
        if (cancelled || !source) return;
        if (isTauriRuntime() && /^https?:\/\//i.test(source.url)) {
          audioEngine.updateQueueItemUrl(currentTrack.id, source.url, cacheKey);
        }
        await audioEngine.load(source.url, source.crossOrigin, autoPlay, cacheKey);
        if (cancelled) return;
        loadedTrackKeyRef.current = currentTrackKey;
        const pendingSeek = pendingResumeSeekRef.current;
        if (pendingSeek && pendingSeek.trackKey === currentTrackKey) {
          pendingResumeSeekRef.current = null;
          audioEngine.seek(pendingSeek.seconds);
        }
        if (shouldPlayRef.current) {
          // Tauri 原生内核已通过 load(..., autoPlay) 原子设置自动播放，仅在非 Tauri 或状态变化时补调 play
          if (!isTauriRuntime() || !autoPlay) {
            await audioEngine.play();
          }
        } else {
          if (isTauriRuntime() && autoPlay) {
            await audioEngine.pause();
          }
          dispatch({ type: "setPlaybackStatus", status: "paused" });
        }
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        if (!cancelled) {
          const message =
            error instanceof Error
              ? error.message
              : typeof error === "string" && error.trim()
                ? error
                : "音源解析失败";
          if (shouldPlayRef.current) {
            scheduleWeakNetworkRecovery(message);
          } else {
            dispatch({ type: "setPlaybackStatus", status: "error", error: message });
            dispatch({ type: "showToast", message });
          }
        }
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [currentTrack, currentTrackKey]);

  useEffect(() => {
    audioEngine.applySettings({
      volume: state.sound.volume,
      muted: state.sound.muted,
      eq: state.sound.eq,
      bypass: state.sound.bypass,
      bass: state.sound.bass,
      width: state.sound.width,
      loudness: state.sound.loudness,
      reverb: state.sound.reverb,
      reverbMode: state.sound.reverbMode,
      inputGain: state.sound.inputGain,
      pitch: state.sound.pitch,
      surroundEnabled: state.sound.surroundEnabled,
      surroundSpeed: state.sound.surroundSpeed,
      surroundRadius: state.sound.surroundRadius,
    });
  }, [state.sound]);

  // 断点续播：每 3 秒节流保存播放进度，暂停/切歌/退后台时立即落盘
  useEffect(() => {
    const now = Date.now();
    if (!state.isPlaying || now - lastSavedResumeAtRef.current >= 3000) {
      lastSavedResumeAtRef.current = now;
      saveResumePosition(currentTrack.id, state.elapsed);
    }
  }, [currentTrack.id, state.elapsed, state.isPlaying]);

  useEffect(() => {
    const flushResume = () => {
      saveResumePosition(currentTrackIdRef.current, elapsedRef.current);
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flushResume();
    };
    window.addEventListener("pagehide", flushResume);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      flushResume();
      window.removeEventListener("pagehide", flushResume);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  // 仅在真实播放中累计听歌时长（每 5 秒落盘一次，暂停时零唤醒）与累计听歌首数
  const countedPlayKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (state.playbackStatus !== "playing") return;
    if (countedPlayKeyRef.current !== currentTrackKey) {
      countedPlayKeyRef.current = currentTrackKey;
      incrementListeningPlays();
    }
    const timer = window.setInterval(() => {
      addListeningSeconds(5);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [state.playbackStatus, currentTrackKey]);

  // 播放稳定后静默预解析邻近 3 首（下 1 首、下 2 首、上 1 首）并回写给 Rust 原生队列，
  // 让锁屏/后台状态栏手动切歌和自动下一首都由原生层 0ms 直接完成
  useEffect(() => {
    if (state.playbackStatus !== "playing") return;
    if (TRACKS.length <= 1) return;

    const candidateOffsets = [1, 2, -1];
    const targets: Track[] = [];
    const seen = new Set<string>([currentTrack.id]);
    for (const offset of candidateOffsets) {
      const idx = (state.currentIndex + offset + TRACKS.length) % TRACKS.length;
      const track = TRACKS[idx];
      if (track && !seen.has(track.id) && track.sourceId && track.musicInfo) {
        seen.add(track.id);
        targets.push(track);
      }
    }
    if (!targets.length) return;

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      const quality = loadPreferredQuality();
      void (async () => {
        for (const target of targets) {
          if (controller.signal.aborted) break;
          const cacheKey = `${target.id}:${quality}`;
          if (isTauriRuntime()) {
            const cached = await audioEngine.getCachedPath(cacheKey);
            if (cached) continue;
          }
          try {
            const resolved = await sourceResolverRef.current.resolve(
              target,
              { quality },
              controller.signal,
            );
            if (!controller.signal.aborted && isTauriRuntime() && /^https?:\/\//i.test(resolved.url)) {
              audioEngine.updateQueueItemUrl(target.id, resolved.url, cacheKey);
            }
          } catch {
            // 静默预解析失败不打扰用户
          }
        }
      })();
    }, 1500);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [state.playbackStatus, state.currentIndex, currentTrack.id]);

  // 同步系统 MediaSession 与安卓原生媒体通知/灵动岛（小米澎湃超级岛、锁屏卡片与耳机按键）
  useEffect(() => {
    const bridge = (window as typeof window & {
      MoshengAndroidMedia?: {
        sync: (
          title: string,
          artist: string,
          album: string,
          artworkUrl: string,
          isPlaying: boolean,
          positionMs: number,
          durationMs: number,
          rate: number,
        ) => void;
      };
    }).MoshengAndroidMedia;
    if (bridge) {
      const duration = state.audioDuration || parseTime(currentTrack.duration);
      try {
        bridge.sync(
          currentTrack.title,
          currentTrack.artist,
          currentTrack.album || "墨声 Mosheng",
          currentTrack.imageUrl || "",
          state.isPlaying,
          Math.max(0, Math.round(state.elapsed * 1000)),
          Math.max(0, Math.round(duration * 1000)),
          state.sound.pitch || 1,
        );
      } catch {
        // 忽略桥接异常
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    currentTrack.id,
    currentTrack.title,
    currentTrack.artist,
    currentTrack.album,
    currentTrack.imageUrl,
    currentTrack.duration,
    state.isPlaying,
    state.playbackStatus,
    state.audioDuration,
    state.sound.pitch,
  ]);

  useEffect(() => {
    const win = window as typeof window & {
      __moshengMediaAction?: (action: string, seekMs?: number) => void;
    };
    win.__moshengMediaAction = (action: string, seekMs?: number) => {
      if (action === "play") {
        if (!shouldPlayRef.current) dispatch({ type: "togglePlay" });
      } else if (action === "pause") {
        if (shouldPlayRef.current) dispatch({ type: "togglePlay" });
      } else if (action === "syncPlay") {
        if (!shouldPlayRef.current) {
          skipNextPlaySyncRef.current = true;
          dispatch({ type: "syncPlayingFlag", isPlaying: true });
        }
      } else if (action === "syncPause") {
        if (shouldPlayRef.current) {
          skipNextPlaySyncRef.current = true;
          dispatch({ type: "syncPlayingFlag", isPlaying: false });
        }
      } else if (action === "syncSeek" && typeof seekMs === "number" && Number.isFinite(seekMs)) {
        dispatch({ type: "setElapsed", elapsed: Math.max(0, seekMs / 1000) });
      } else if (action === "next") {
        dispatch({ type: "nextTrack", autoPlay: true });
      } else if (action === "prev") {
        dispatch({ type: "prevTrack", autoPlay: true });
      } else if (action === "seek" && typeof seekMs === "number" && Number.isFinite(seekMs)) {
        const seconds = Math.max(0, seekMs / 1000);
        audioEngine.seek(seconds);
        dispatch({ type: "setElapsed", elapsed: seconds });
      } else if (action === "checkEnded") {
        // 熄屏守护唤醒：核对原生播放器真实快照，若曲目已结束但 ended 事件被系统节流，立即切下一首
        void audioEngine.getSnapshot().then((snap) => {
          if (!snap) return;
          const isCurrentLoaded = loadedTrackKeyRef.current === currentTrackKeyRef.current;
          if (!isCurrentLoaded) return;
          const endMs = snap.bufferedMs > 0 ? snap.bufferedMs : (snap.durationMs ?? 0);
          if (
            snap.status === "ended" ||
            (shouldPlayRef.current && endMs > 0 && snap.currentMs + 180 >= endMs)
          ) {
            triggerEndedOnce(true);
          }
        });
      }
    };
    return () => {
      delete win.__moshengMediaAction;
    };
  }, []);

  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    const session = navigator.mediaSession;
    try {
      const artwork: MediaImage[] = [];
      if (currentTrack.imageUrl) {
        artwork.push(
          { src: currentTrack.imageUrl, sizes: "256x256", type: "image/jpeg" },
          { src: currentTrack.imageUrl, sizes: "512x512", type: "image/jpeg" },
        );
      }
      session.metadata = new MediaMetadata({
        title: currentTrack.title,
        artist: currentTrack.artist,
        album: currentTrack.album || "墨声 Mosheng",
        artwork,
      });
    } catch {
      // 忽略部分 WebView 不支持 MediaMetadata 构造的异常
    }
  }, [currentTrack]);

  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    const session = navigator.mediaSession;
    session.playbackState = state.isPlaying ? "playing" : "paused";
    const duration = state.audioDuration || parseTime(currentTrack.duration);
    if (duration > 0 && typeof session.setPositionState === "function") {
      try {
        session.setPositionState({
          duration,
          playbackRate: state.sound.pitch || 1,
          position: Math.min(duration, Math.max(0, state.elapsed)),
        });
      } catch {
        // 忽略非法时间参数
      }
    }
    // 仅在播放状态、曲目时长或倍速变化时同步系统进度，避免每秒多次跨进程唤醒
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.isPlaying, state.audioDuration, state.sound.pitch, currentTrack.id, currentTrack.duration]);

  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    const session = navigator.mediaSession;
    const bind = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
      try {
        session.setActionHandler(action, handler);
      } catch {
        // 忽略不支持的媒体动作
      }
    };
    bind("play", () => {
      if (!shouldPlayRef.current) dispatch({ type: "togglePlay" });
    });
    bind("pause", () => {
      if (shouldPlayRef.current) dispatch({ type: "togglePlay" });
    });
    bind("previoustrack", () => dispatch({ type: "prevTrack", autoPlay: true }));
    bind("nexttrack", () => dispatch({ type: "nextTrack", autoPlay: true }));
    bind("seekto", (details) => {
      if (typeof details.seekTime === "number" && Number.isFinite(details.seekTime)) {
        audioEngine.seek(details.seekTime);
        dispatch({ type: "setElapsed", elapsed: details.seekTime });
      }
    });
    return () => {
      bind("play", null);
      bind("pause", null);
      bind("previoustrack", null);
      bind("nexttrack", null);
      bind("seekto", null);
    };
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(SOUND_STORAGE_KEY, JSON.stringify(state.sound));
      window.localStorage.setItem(SOURCE_STORAGE_KEY, JSON.stringify(state.sources));
      window.localStorage.setItem("mosheng.play-mode.v1", state.playMode);
      window.localStorage.setItem(
        "mosheng.library.v1",
        JSON.stringify({
          playHistory: state.playHistory,
          favorites: state.favorites,
          customLists: state.customLists,
          currentTrackId: currentTrack.id,
        }),
      );
      const pinnedIds = new Set<string>([
        currentTrack.id,
        ...state.favorites,
        ...state.playHistory,
        ...state.customLists.flatMap((list) => list.trackIds),
        ...loadDownloadHistory().map((item) => item.id),
      ]);
      persistTracks(pinnedIds);
    } catch {
      // Storage can be unavailable in private or restricted webviews.
    }
  }, [state.sound, state.sources, state.playHistory, state.favorites, state.customLists, state.playMode, currentTrack.id]);

  const value = useMemo(() => {
    const query = state.query.trim().toLowerCase();
    const visibleTracks = TRACKS.filter(
      (track) =>
        !query ||
        track.title.toLowerCase().includes(query) ||
        track.artist.toLowerCase().includes(query) ||
        track.album.toLowerCase().includes(query),
    );

    return {
      state,
      dispatch,
      currentTrack,
      visibleTracks,
    };
  }, [state]);

  return <PlayerContext.Provider value={value}>{children}</PlayerContext.Provider>;
}

export function usePlayer(): PlayerContextValue {
  const context = useContext(PlayerContext);
  if (!context) throw new Error("usePlayer must be used inside PlayerProvider");
  return context;
}

export function isView(value: string): value is View {
  return value === "home" || value === "flow" || value === "detail" || value === "artist" || value === "list" || value === "library" || value === "platforms" || value === "settings";
}
