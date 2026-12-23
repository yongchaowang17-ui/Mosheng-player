import type { Track } from "../types";

const TRACKS_STORAGE_KEY = "mosheng.tracks.v1";
const MAX_PERSISTED_TRACKS = 800;

const BUILTIN_TRACKS: Track[] = [
  {
    id: "sea-sky",
    audioUrl: "/audio/track-1.mp3",
    title: "Rolling In The Deep",
    artist: "Adele",
    album: "Pay Close Attention : XL Recordings",
    duration: "3:48",
    current: "0:00",
    source: "本地缓存 · MP3",
    rawHsl: { h: 4, s: 88, l: 48 },
    cover: "linear-gradient(135deg, #7f1d1d 0%, #b91c1c 48%, #2a0a0a 100%)",
    lyrics: [
      "We could have had it all",
      "Rolling in the deep",
      "You had my heart inside of your hand",
      "And you played it to the beat",
    ],
  },
  {
    id: "blue-ideal",
    audioUrl: "/audio/track-2.mp3",
    title: "Easy On Me",
    artist: "Adele",
    album: "30",
    duration: "3:44",
    current: "0:00",
    source: "本地缓存 · MP3",
    rawHsl: { h: 216, s: 72, l: 22 },
    cover: "linear-gradient(135deg, #0f172a 0%, #1e3a8a 52%, #081229 100%)",
    lyrics: [
      "Go easy on me, baby",
      "I was still a child",
      "Didn't get the chance to",
      "Feel the world around me",
    ],
  },
  {
    id: "mountain-sea",
    audioUrl: "/audio/track-3.mp3",
    title: "Whataya Want From Me",
    artist: "Adam Lambert",
    album: "Het Beste Uit 2500x Top 40",
    duration: "3:48",
    current: "0:00",
    source: "本地缓存 · MP3",
    rawHsl: { h: 152, s: 65, l: 38 },
    cover: "linear-gradient(135deg, #064e3b 0%, #047857 45%, #0b1f19 100%)",
    lyrics: [
      "I'm forgiven by you",
      "I'm not more than ordinary",
      "Just what you want from me",
      "I'm giving you all of me",
    ],
  },
  {
    id: "lonely-patience",
    audioUrl: "/audio/track-4.mp3",
    title: "Mad World",
    artist: "Adam Lambert",
    album: "American Idol: Season 8",
    duration: "3:03",
    current: "0:00",
    source: "本地缓存 · MP3",
    rawHsl: { h: 0, s: 3, l: 50 },
    cover: "linear-gradient(135deg, #27272a 0%, #52525b 50%, #18181b 100%)",
    lyrics: [
      "All around me are familiar faces",
      "Worn out places, worn out faces",
      "Bright and early for their daily races",
      "Going nowhere, going nowhere",
    ],
  },
];

const BUILTIN_TRACK_IDS = new Set(BUILTIN_TRACKS.map((track) => track.id));

function sanitizeTrackForStorage(track: Track): Track {
  // 剔除大体积歌词文本缓存，保留全部播放与展示必需元数据
  const {
    lyricsLrc: _lrc,
    lyricsTranslation: _trans,
    lyricsRomanization: _roma,
    lyricsAwlrc: _awlrc,
    ...rest
  } = track;
  return {
    ...rest,
    lyrics: Array.isArray(rest.lyrics) ? rest.lyrics.slice(0, 6) : [],
  };
}

function loadPersistedTracks(): Track[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(TRACKS_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is Track => {
      if (!item || typeof item !== "object") return false;
      const candidate = item as Partial<Track>;
      return (
        typeof candidate.id === "string" &&
        candidate.id.length > 0 &&
        !BUILTIN_TRACK_IDS.has(candidate.id) &&
        typeof candidate.title === "string"
      );
    });
  } catch {
    return [];
  }
}

export const TRACKS: Track[] = [...BUILTIN_TRACKS, ...loadPersistedTracks()];

export function persistTracks(pinnedIds?: Iterable<string>): void {
  if (typeof window === "undefined") return;
  const pinned = new Set<string>(pinnedIds ?? []);
  const customTracks = TRACKS.filter((track) => !BUILTIN_TRACK_IDS.has(track.id)).map(
    sanitizeTrackForStorage,
  );

  // 超出容量上限时优先保留收藏、歌单、播放记录与当前曲目，绝不丢歌单
  let toSave = customTracks;
  if (customTracks.length > MAX_PERSISTED_TRACKS) {
    const keptPinned = customTracks.filter((track) => pinned.has(track.id));
    const others = customTracks.filter((track) => !pinned.has(track.id));
    const remainingBudget = Math.max(0, MAX_PERSISTED_TRACKS - keptPinned.length);
    toSave = [...keptPinned, ...others.slice(-remainingBudget)];
  }

  try {
    window.localStorage.setItem(TRACKS_STORAGE_KEY, JSON.stringify(toSave));
  } catch {
    // 存储空间紧张时仅保留核心收藏与最近曲目再试一次
    try {
      const compact = toSave.filter((track) => pinned.has(track.id)).slice(-300);
      window.localStorage.setItem(TRACKS_STORAGE_KEY, JSON.stringify(compact));
    } catch {
      // 忽略私密模式等不可写环境
    }
  }
}

export function addTrack(track: Track): number {
  const existing = TRACKS.findIndex((item) => item.id === track.id);
  if (existing >= 0) {
    // 若新曲目补全了封面或 musicInfo，同步更新并落盘
    if (!BUILTIN_TRACK_IDS.has(track.id)) {
      TRACKS[existing] = { ...TRACKS[existing], ...track };
      persistTracks();
    }
    return existing;
  }
  TRACKS.push(track);
  persistTracks();
  return TRACKS.length - 1;
}
