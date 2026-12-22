import { isTauriRuntime, request } from "./http";
import type { Track } from "../types";

export type LyricLine = {
  time: number;
  text: string;
  extended: string[];
};

export type ParsedLyrics = {
  lines: LyricLine[];
  offset: number;
  tags: Record<string, string>;
};

const TIME_TAG = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
const METADATA_TAG = /^\[(ti|ar|al|by|offset):([^]]*)\]$/i;

function parseTime(minutes: string, seconds: string, fraction?: string): number {
  const ms = fraction ? Number(fraction.padEnd(3, "0")) : 0;
  return Number(minutes) * 60_000 + Number(seconds) * 1_000 + ms;
}

export function parseLrc(lrc: string): ParsedLyrics {
  const tags: Record<string, string> = {};
  const lines: LyricLine[] = [];
  let offset = 0;

  for (const rawLine of lrc.split(/\r\n|\n|\r/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const metadata = METADATA_TAG.exec(line);
    if (metadata) {
      const key = metadata[1].toLowerCase();
      const value = metadata[2].trim();
      tags[key] = value;
      if (key === "offset") offset = Number(value) || 0;
      continue;
    }

    TIME_TAG.lastIndex = 0;
    const times: number[] = [];
    let match: RegExpExecArray | null;
    while ((match = TIME_TAG.exec(line))) {
      times.push(parseTime(match[1], match[2], match[3]));
    }
    if (!times.length) continue;
    const text = line.replace(TIME_TAG, "").replace(/<\d+,\d+>/g, "").trim();
    if (!text) continue;
    for (const time of times) lines.push({ time, text, extended: [] });
  }

  lines.sort((a, b) => a.time - b.time);
  return { lines, offset, tags };
}

function secondsToLrcTime(seconds: number): string {
  const safe = Math.max(0, seconds);
  const minutes = Math.floor(safe / 60);
  const rest = safe - minutes * 60;
  return `${String(minutes).padStart(2, "0")}:${rest.toFixed(2).padStart(5, "0")}`;
}

function kuwoResponseToLrc(payload: any): string {
  const list = payload?.data?.lrclist;
  if (!Array.isArray(list)) return "";
  return list
    .map((item: any) => {
      const rawTime = String(item?.time ?? "0");
      const seconds = rawTime.includes(":")
        ? rawTime.split(":").reduce((total, part, index) => total + Number(part) * (index === 0 ? 60 : 1), 0)
        : Number(rawTime);
      return `[${secondsToLrcTime(seconds)}]${String(item?.lineLyric ?? "").trim()}`;
    })
    .filter((line: string) => !line.endsWith("]"))
    .join("\n");
}

const lyricCache = new Map<string, ParsedLyrics>();

function mergeExtendedLyrics(base: ParsedLyrics, source?: string): ParsedLyrics {
  if (!source?.trim() || !base.lines.length) return base;
  const extended = parseLrc(source);
  for (const line of extended.lines) {
    const exact = base.lines.find((candidate) => candidate.time === line.time);
    const nearby =
      exact ??
      base.lines.find(
        (candidate) =>
          Math.abs(candidate.time - line.time) <= 30 &&
          !candidate.extended.includes(line.text),
      );
    if (nearby && !nearby.extended.includes(line.text)) {
      nearby.extended.push(line.text);
    }
  }
  return base;
}

function decodeBase64Utf8(input: string): string {
  try {
    const binary = atob(input.replace(/\s+/g, ""));
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    return new TextDecoder("utf-8").decode(bytes);
  } catch {
    return "";
  }
}

async function fetchKuwoLyrics(track: Track, signal: AbortSignal): Promise<string> {
  const songmid = String(track.musicInfo?.songmid ?? "").replace(/^MUSIC_/, "");
  if (!songmid) return "";
  const baseUrl = isTauriRuntime()
    ? "https://m.kuwo.cn"
    : `${window.location.origin}/__proxy/kuwo-lyric`;
  const url = `${baseUrl}/newh5/singles/songinfoandlrc?musicId=${encodeURIComponent(songmid)}`;
  const response = await request(url, { signal });
  if (!response.ok) return "";
  return kuwoResponseToLrc(await response.json());
}

async function fetchKugouLyrics(track: Track, signal: AbortSignal): Promise<string> {
  const hash = String(track.musicInfo?.hash ?? "").trim();
  if (!hash) return "";
  const searchBase = isTauriRuntime()
    ? "https://krcs.kugou.com"
    : `${window.location.origin}/__proxy/kugou-krc`;
  const searchUrl = `${searchBase}/search?ver=1&man=yes&client=mobi&keyword=${encodeURIComponent(track.title)}&duration=${Math.round((Number(track.musicInfo?.duration) || 0) * 1000)}&hash=${encodeURIComponent(hash)}&album_audio_id=`;
  const searchResponse = await request(searchUrl, { signal });
  if (!searchResponse.ok) return "";
  const searchData = await searchResponse.json();
  const candidate = Array.isArray(searchData?.candidates) ? searchData.candidates[0] : null;
  if (!candidate?.id || !candidate?.accesskey) return "";

  const dlBase = isTauriRuntime()
    ? "https://lyrics.kugou.com"
    : `${window.location.origin}/__proxy/kugou-lyric`;
  const dlUrl = `${dlBase}/download?ver=1&client=pc&id=${encodeURIComponent(String(candidate.id))}&accesskey=${encodeURIComponent(String(candidate.accesskey))}&fmt=lrc&charset=utf8`;
  const dlResponse = await request(dlUrl, { signal });
  if (!dlResponse.ok) return "";
  const dlData = await dlResponse.json();
  return typeof dlData?.content === "string" ? decodeBase64Utf8(dlData.content) : "";
}

async function fetchQqLyrics(track: Track, signal: AbortSignal): Promise<{ lrc: string; trans?: string }> {
  const songmid = String(track.musicInfo?.songmid ?? "").trim();
  if (!songmid) return { lrc: "" };
  const baseUrl = isTauriRuntime()
    ? "https://c.y.qq.com"
    : `${window.location.origin}/__proxy/qq`;
  const url = `${baseUrl}/lyric/fcgi-bin/fcg_query_lyric_new.fcg?songmid=${encodeURIComponent(songmid)}&format=json&nobase64=1`;
  const headers = isTauriRuntime() ? { Referer: "https://y.qq.com/" } : undefined;
  const response = await request(url, { signal, headers });
  if (!response.ok) return { lrc: "" };
  const payload = await response.json();
  return {
    lrc: typeof payload?.lyric === "string" ? payload.lyric : "",
    trans: typeof payload?.trans === "string" ? payload.trans : undefined,
  };
}

async function fetchNeteaseLyrics(track: Track, signal: AbortSignal): Promise<{ lrc: string; trans?: string }> {
  const id = String(track.musicInfo?.songmid ?? "").trim();
  if (!id) return { lrc: "" };
  const baseUrl = isTauriRuntime()
    ? "https://music.163.com"
    : `${window.location.origin}/__proxy/wy`;
  const url = `${baseUrl}/api/song/lyric?id=${encodeURIComponent(id)}&lv=-1&kv=-1&tv=-1`;
  const headers = isTauriRuntime() ? { Referer: "https://music.163.com/", "User-Agent": "Mozilla/5.0" } : undefined;
  const response = await request(url, { signal, headers });
  if (!response.ok) return { lrc: "" };
  const payload = await response.json();
  return {
    lrc: typeof payload?.lrc?.lyric === "string" ? payload.lrc.lyric : "",
    trans: typeof payload?.tlyric?.lyric === "string" ? payload.tlyric.lyric : undefined,
  };
}

async function fetchMiguLyrics(track: Track, signal: AbortSignal): Promise<string> {
  const rawUrl = String(track.musicInfo?.lrcUrl ?? "").trim();
  if (!rawUrl) return "";
  const url = isTauriRuntime()
    ? rawUrl
    : `${window.location.origin}/__proxy/audio?target=${encodeURIComponent(rawUrl)}`;
  const response = await request(url, { signal });
  if (!response.ok) return "";
  return response.text();
}

export class LyricResolver {
  async resolve(track: Track, signal: AbortSignal): Promise<ParsedLyrics | null> {
    const cacheKey = `${track.id}:${track.sourceId ?? "local"}`;
    const cached = lyricCache.get(cacheKey);
    if (cached) return cached;

    if (track.lyricsLrc) {
      const parsed = mergeExtendedLyrics(
        parseLrc(track.lyricsLrc),
        track.lyricsTranslation,
      );
      mergeExtendedLyrics(parsed, track.lyricsRomanization);
      if (track.lyricsAwlrc) {
        const karaoke = parseLrc(track.lyricsAwlrc);
        if (karaoke.lines.length) {
          parsed.lines = karaoke.lines;
          parsed.tags = { ...parsed.tags, ...karaoke.tags };
          parsed.offset = karaoke.offset || parsed.offset;
          mergeExtendedLyrics(parsed, track.lyricsTranslation);
          mergeExtendedLyrics(parsed, track.lyricsRomanization);
        }
      }
      if (parsed.lines.length) {
        lyricCache.set(cacheKey, parsed);
        return parsed;
      }
    }

    let lrc = "";
    let translation = track.lyricsTranslation;

    switch (track.sourceId) {
      case "kw":
        lrc = await fetchKuwoLyrics(track, signal);
        break;
      case "kg":
        lrc = await fetchKugouLyrics(track, signal);
        break;
      case "tx": {
        const res = await fetchQqLyrics(track, signal);
        lrc = res.lrc;
        translation = translation || res.trans;
        break;
      }
      case "wy": {
        const res = await fetchNeteaseLyrics(track, signal);
        lrc = res.lrc;
        translation = translation || res.trans;
        break;
      }
      case "mg":
        lrc = await fetchMiguLyrics(track, signal);
        break;
      default:
        return null;
    }

    if (!lrc.trim()) return null;
    const parsed = mergeExtendedLyrics(parseLrc(lrc), translation);
    mergeExtendedLyrics(parsed, track.lyricsRomanization);
    if (parsed.lines.length) lyricCache.set(cacheKey, parsed);
    return parsed.lines.length ? parsed : null;
  }
}
