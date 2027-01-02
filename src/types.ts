export type View = "home" | "flow" | "detail" | "artist" | "list" | "library" | "platforms" | "profile" | "settings";
export type SourcePlatform = "local" | "kw" | "kg" | "tx" | "wy" | "mg";
export type PlayMode = "order" | "repeat-all" | "repeat-one" | "shuffle";

export type RawHsl = {
  h: number;
  s: number;
  l: number;
};

export type CustomEqPreset = {
  id: string;
  name: string;
  values: number[];
};

export type Track = {
  id: string;
  audioUrl?: string;
  cacheUrl?: string;
  remoteUrl?: string;
  sourceId?: string;
  musicInfo?: Record<string, unknown>;
  imageUrl?: string;
  title: string;
  artist: string;
  album: string;
  duration: string;
  current: string;
  source: string;
  rawHsl: RawHsl;
  cover: string;
  lyrics: string[];
  lyricsLrc?: string;
  lyricsTranslation?: string;
  lyricsRomanization?: string;
  lyricsAwlrc?: string;
};

export type SoundState = {
  volume: number;
  previousVolume: number;
  muted: boolean;
  eqOpen: boolean;
  bypass: boolean;
  preset: string;
  eq: number[];
  bass: number;
  width: number;
  loudness: boolean;
  reverb: number;
  reverbMode: import("./lib/soundEffects").ReverbMode;
  inputGain: number;
  pitch: number;
  surroundEnabled: boolean;
  surroundSpeed: number;
  surroundRadius: number;
  customEqPresets: CustomEqPreset[];
};

export type SourceConfig = {
  id: string;
  name: string;
  kind: "local" | "remote" | "script";
  endpoint: string;
  detail: string;
  enabled: boolean;
  priority: number;
  script?: string;
  scriptUrl?: string;
};

export type CustomTrackList = {
  id: string;
  name: string;
  trackIds: string[];
};

export type PlaybackStatus =
  | "idle"
  | "loading"
  | "playing"
  | "paused"
  | "buffering"
  | "sourceRefreshing"
  | "ended"
  | "error";

export type PlayerState = {
  view: View;
  previousView: View;
  currentIndex: number;
  isPlaying: boolean;
  isLiked: boolean;
  playMode: PlayMode;
  isLocalFallback: boolean;
  query: string;
  queueOpen: boolean;
  elapsed: number;
  audioDuration: number;
  playbackStatus: PlaybackStatus;
  playbackError: string | null;
  reloadNonce: number;
  forceRefresh: boolean;
  sourceUrl: string | null;
  activePlatform: SourcePlatform;
  selectedArtist: string | null;
  sources: SourceConfig[];
  playHistory: string[];
  favorites: string[];
  customLists: CustomTrackList[];
  sound: SoundState;
  toast: { message: string; key: number } | null;
};

export type PlayerAction =
  | { type: "setView"; view: View }
  | { type: "selectTrack"; index: number; autoPlay?: boolean }
  | { type: "syncNativeTrack"; index: number }
  | { type: "syncPlayingFlag"; isPlaying: boolean }
  | { type: "nextTrack"; autoPlay?: boolean; fromEnded?: boolean }
  | { type: "prevTrack"; autoPlay?: boolean }
  | { type: "cyclePlayMode" }
  | { type: "setPlayMode"; mode: PlayMode }
  | { type: "retryTrack"; refreshSource?: boolean }
  | { type: "togglePlay" }
  | { type: "toggleLike" }
  | { type: "toggleMode" }
  | { type: "setQuery"; query: string }
  | { type: "toggleQueue"; open?: boolean }
  | { type: "setElapsed"; elapsed: number }
  | { type: "setPlaybackStatus"; status: PlaybackStatus; error?: string | null }
  | { type: "setPlaybackTime"; currentTime: number; duration: number }
  | { type: "setSourceUrl"; url: string | null }
  | { type: "setActivePlatform"; platform: SourcePlatform }
  | { type: "setArtist"; artist: string | null }
  | { type: "setSources"; sources: SourceConfig[] }
  | { type: "addSource"; source: SourceConfig }
  | { type: "upsertSources"; sources: SourceConfig[] }
  | { type: "setAllSourcesEnabled"; enabled: boolean }
  | { type: "removeSource"; id: string }
  | { type: "toggleSource"; id: string }
  | { type: "toggleFavorite"; trackId: string }
  | { type: "addFavorites"; trackIds: string[] }
  | { type: "removeFavorites"; trackIds: string[] }
  | { type: "removeHistoryTracks"; trackIds: string[] }
  | { type: "createList"; name: string; initialTrackIds?: string[] }
  | { type: "removeList"; id: string }
  | { type: "addTrackToList"; listId: string; trackId: string }
  | { type: "addTracksToList"; listId: string; trackIds: string[] }
  | { type: "removeTrackFromList"; listId: string; trackId: string }
  | { type: "removeTracksFromList"; listId: string; trackIds: string[] }
  | { type: "setVolume"; volume: number }
  | { type: "toggleMute" }
  | { type: "toggleEq" }
  | { type: "toggleBypass" }
  | { type: "setPreset"; preset: string }
  | { type: "setEqBand"; index: number; value: number }
  | { type: "resetEq" }
  | { type: "setBass"; value: number }
  | { type: "setWidth"; value: number }
  | { type: "toggleLoudness" }
  | { type: "setReverb"; value: number }
  | { type: "setReverbMode"; mode: import("./lib/soundEffects").ReverbMode }
  | { type: "setInputGain"; value: number }
  | { type: "setPitch"; value: number }
  | { type: "toggleSurround" }
  | { type: "setSurroundSpeed"; value: number }
  | { type: "setSurroundRadius"; value: number }
  | { type: "saveEqPreset"; name: string }
  | { type: "removeEqPreset"; id: string }
  | { type: "showToast"; message: string }
  | { type: "hideToast" };
