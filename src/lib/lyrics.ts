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

const TIME_TAG = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d+))?\]/g;
const METADATA_TAG = /^\[(ti|ar|al|by|offset):([^]]*)\]$/i;
const DEFAULT_UA =
  "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36";

function parseTime(minutes: string, seconds: string, fraction?: string): number {
  const ms = fraction ? Number(fraction.slice(0, 3).padEnd(3, "0")) : 0;
  return Number(minutes) * 60_000 + Number(seconds) * 1_000 + ms;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

export function parseLrc(lrc: string): ParsedLyrics {
  const tags: Record<string, string> = {};
  const lines: LyricLine[] = [];
  let offset = 0;

  for (const rawLine of decodeHtmlEntities(lrc).split(/\r\n|\n|\r/)) {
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
  const safe = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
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
      const text = String(item?.lineLyric ?? "").trim();
      if (!text || !Number.isFinite(seconds)) return "";
      return `[${secondsToLrcTime(seconds)}]${text}`;
    })
    .filter(Boolean)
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

async function safeJson(response: Response): Promise<any> {
  if (!response.ok) return null;
  const text = (await response.text()).trim();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    // 兼容可能带 JSONP 包装的返回
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(text.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

async function fetchKuwoLyrics(track: Track, signal: AbortSignal): Promise<string> {
  const songmid = String(track.musicInfo?.songmid ?? "").replace(/^MUSIC_/, "").trim();
  if (!songmid) return "";
  const headers = isTauriRuntime()
    ? { "User-Agent": DEFAULT_UA, Referer: "https://m.kuwo.cn/" }
    : undefined;

  // 主接口：m.kuwo.cn
  try {
    const baseUrl = isTauriRuntime()
      ? "https://m.kuwo.cn"
      : `${window.location.origin}/__proxy/kuwo-lyric`;
    const url = `${baseUrl}/newh5/singles/songinfoandlrc?musicId=${encodeURIComponent(songmid)}`;
    const lrc = kuwoResponseToLrc(await safeJson(await request(url, { signal, headers })));
    if (lrc.trim()) return lrc;
  } catch {
    if (signal.aborted) throw new DOMException("Aborted", "AbortError");
  }

  // 备用接口：kuwo.cn openapi（Tauri 端直连）
  if (isTauriRuntime()) {
    try {
      const fallbackUrl = `https://kuwo.cn/openapi/v1/www/lyric/getlyric?musicId=${encodeURIComponent(songmid)}`;
      const lrc = kuwoResponseToLrc(
        await safeJson(
          await request(fallbackUrl, {
            signal,
            headers: { "User-Agent": DEFAULT_UA, Referer: "https://www.kuwo.cn/" },
          }),
        ),
      );
      if (lrc.trim()) return lrc;
    } catch {
      if (signal.aborted) throw new DOMException("Aborted", "AbortError");
    }
  }
  return "";
}

async function fetchKugouLyrics(track: Track, signal: AbortSignal): Promise<string> {
  const hash = String(track.musicInfo?.hash ?? "").trim();
  const keyword = [track.artist, track.title].filter(Boolean).join(" - ") || track.title;
  const durationMs = Math.round((Number(track.musicInfo?.duration) || 0) * 1000);
  const headers = isTauriRuntime() ? { "User-Agent": DEFAULT_UA } : undefined;
  const searchBase = isTauriRuntime()
    ? "https://krcs.kugou.com"
    : `${window.location.origin}/__proxy/kugou-krc`;
  const searchUrl = `${searchBase}/search?ver=1&man=yes&client=mobi&keyword=${encodeURIComponent(keyword)}&duration=${durationMs}&hash=${encodeURIComponent(hash)}&album_audio_id=`;
  const searchData = await safeJson(await request(searchUrl, { signal, headers }));
  const candidate =
    (Array.isArray(searchData?.candidates) ? searchData.candidates[0] : null) ??
    (Array.isArray(searchData?.ugccandidates) ? searchData.ugccandidates[0] : null) ??
    (Array.isArray(searchData?.ai_candidates) ? searchData.ai_candidates[0] : null);
  if (!candidate?.id || !candidate?.accesskey) return "";

  const dlBase = isTauriRuntime()
    ? "https://lyrics.kugou.com"
    : `${window.location.origin}/__proxy/kugou-lyric`;
  const dlUrl = `${dlBase}/download?ver=1&client=pc&id=${encodeURIComponent(String(candidate.id))}&accesskey=${encodeURIComponent(String(candidate.accesskey))}&fmt=lrc&charset=utf8`;
  const dlData = await safeJson(await request(dlUrl, { signal, headers }));
  return typeof dlData?.content === "string" ? decodeBase64Utf8(dlData.content) : "";
}

async function fetchQqLyricsByMid(
  songmid: string,
  signal: AbortSignal,
): Promise<{ lrc: string; trans?: string }> {
  if (!songmid) return { lrc: "" };
  const baseUrl = isTauriRuntime()
    ? "https://c.y.qq.com"
    : `${window.location.origin}/__proxy/qq`;
  const url = `${baseUrl}/lyric/fcgi-bin/fcg_query_lyric_new.fcg?songmid=${encodeURIComponent(songmid)}&format=json&nobase64=1`;
  const headers = isTauriRuntime()
    ? { Referer: "https://y.qq.com/", "User-Agent": DEFAULT_UA }
    : undefined;
  const payload = await safeJson(await request(url, { signal, headers }));
  return {
    lrc: typeof payload?.lyric === "string" ? payload.lyric : "",
    trans: typeof payload?.trans === "string" ? payload.trans : undefined,
  };
}

async function fetchQqLyrics(track: Track, signal: AbortSignal): Promise<{ lrc: string; trans?: string }> {
  const songmid = String(track.musicInfo?.songmid ?? "").trim();
  return fetchQqLyricsByMid(songmid, signal);
}

async function fetchNeteaseLyricsById(
  id: string,
  signal: AbortSignal,
): Promise<{ lrc: string; trans?: string }> {
  if (!id) return { lrc: "" };
  const baseUrl = isTauriRuntime()
    ? "https://music.163.com"
    : `${window.location.origin}/__proxy/wy`;
  const url = `${baseUrl}/api/song/lyric?id=${encodeURIComponent(id)}&lv=-1&kv=-1&tv=-1`;
  const headers = isTauriRuntime()
    ? { Referer: "https://music.163.com/", "User-Agent": DEFAULT_UA }
    : undefined;
  const payload = await safeJson(await request(url, { signal, headers }));
  return {
    lrc: typeof payload?.lrc?.lyric === "string" ? payload.lrc.lyric : "",
    trans: typeof payload?.tlyric?.lyric === "string" ? payload.tlyric.lyric : undefined,
  };
}

async function fetchNeteaseLyrics(track: Track, signal: AbortSignal): Promise<{ lrc: string; trans?: string }> {
  const id = String(track.musicInfo?.songmid ?? "").trim();
  return fetchNeteaseLyricsById(id, signal);
}

async function fetchMiguLyrics(track: Track, signal: AbortSignal): Promise<string> {
  const rawUrl = String(track.musicInfo?.lrcUrl ?? "").trim();
  if (!rawUrl) return "";
  const url = isTauriRuntime()
    ? rawUrl
    : `${window.location.origin}/__proxy/audio?target=${encodeURIComponent(rawUrl)}`;
  const headers = isTauriRuntime() ? { "User-Agent": DEFAULT_UA } : undefined;
  const response = await request(url, { signal, headers });
  if (!response.ok) return "";
  return response.text();
}

function normalizeMatchText(text: string): string {
  return text.toLowerCase().replace(/[\s()（）[\]【】·\-_—]+/g, "");
}

function pickBestCandidate<T>(
  items: T[],
  getTitle: (item: T) => string,
  getArtist: (item: T) => string,
  targetTitle: string,
  targetArtist: string,
): T | null {
  if (!items.length) return null;
  const wantTitle = normalizeMatchText(targetTitle);
  const wantArtist = normalizeMatchText(targetArtist);
  let best: T = items[0];
  let bestScore = -1;
  for (const item of items.slice(0, 8)) {
    const title = normalizeMatchText(getTitle(item));
    const artist = normalizeMatchText(getArtist(item));
    let score = 0;
    if (title === wantTitle) score += 6;
    else if (wantTitle && (title.includes(wantTitle) || wantTitle.includes(title))) score += 3;
    if (wantArtist && artist) {
      if (artist === wantArtist) score += 4;
      else if (artist.includes(wantArtist) || wantArtist.includes(artist)) score += 2;
    }
    if (score > bestScore) {
      bestScore = score;
      best = item;
    }
  }
  return best;
}

/**
 * 跨平台歌词兜底：当酷我/咪咕/酷狗/QQ 等原平台无歌词时，
 * 自动按“歌名 + 歌手”向网易云或 QQ 音乐检索并拉取同步歌词。
 */
async function fetchCrossPlatformFallbackLyrics(
  track: Track,
  signal: AbortSignal,
): Promise<{ lrc: string; trans?: string }> {
  const query = `${track.title} ${track.artist}`.trim();
  if (!query) return { lrc: "" };

  // 1. 优先用网易云兜底（歌词覆盖率最高且带翻译）
  if (track.sourceId !== "wy") {
    try {
      const baseUrl = isTauriRuntime()
        ? "https://music.163.com"
        : `${window.location.origin}/__proxy/wy`;
      const searchUrl = new URL(`${baseUrl}/api/cloudsearch/pc`);
      searchUrl.searchParams.set("s", query);
      searchUrl.searchParams.set("type", "1");
      searchUrl.searchParams.set("limit", "8");
      const headers = isTauriRuntime()
        ? { "User-Agent": DEFAULT_UA, Referer: "https://music.163.com/" }
        : undefined;
      const data = await safeJson(await request(searchUrl, { signal, headers }));
      const songs: any[] = Array.isArray(data?.result?.songs) ? data.result.songs : [];
      const best = pickBestCandidate(
        songs,
        (song) => String(song?.name ?? ""),
        (song) =>
          (Array.isArray(song?.ar) ? song.ar : Array.isArray(song?.artists) ? song.artists : [])
            .map((a: any) => a?.name)
            .filter(Boolean)
            .join("/"),
        track.title,
        track.artist,
      );
      if (best?.id) {
        const res = await fetchNeteaseLyricsById(String(best.id), signal);
        if (parseLrc(res.lrc).lines.length) return res;
      }
    } catch {
      if (signal.aborted) throw new DOMException("Aborted", "AbortError");
    }
  }

  // 2. 其次用 QQ 音乐兜底
  if (track.sourceId !== "tx") {
    try {
      const baseUrl = isTauriRuntime()
        ? "https://c.y.qq.com"
        : `${window.location.origin}/__proxy/qq`;
      const searchUrl = new URL(`${baseUrl}/soso/fcgi-bin/client_search_cp`);
      searchUrl.searchParams.set("w", query);
      searchUrl.searchParams.set("p", "1");
      searchUrl.searchParams.set("n", "8");
      searchUrl.searchParams.set("format", "json");
      const headers = isTauriRuntime()
        ? { "User-Agent": DEFAULT_UA, Referer: "https://y.qq.com/" }
        : undefined;
      const data = await safeJson(await request(searchUrl, { signal, headers }));
      const list: any[] = Array.isArray(data?.data?.song?.list) ? data.data.song.list : [];
      const best = pickBestCandidate(
        list,
        (song) => String(song?.songname ?? ""),
        (song) =>
          Array.isArray(song?.singer)
            ? song.singer.map((s: any) => s?.name).filter(Boolean).join("/")
            : "",
        track.title,
        track.artist,
      );
      if (best?.songmid) {
        const res = await fetchQqLyricsByMid(String(best.songmid), signal);
        if (parseLrc(res.lrc).lines.length) return res;
      }
    } catch {
      if (signal.aborted) throw new DOMException("Aborted", "AbortError");
    }
  }

  return { lrc: "" };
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

    try {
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
          break;
      }
    } catch {
      if (signal.aborted) throw new DOMException("Aborted", "AbortError");
    }

    // 原平台未返回有效时间戳歌词时，自动跨平台兜底匹配（仅在线曲目）
    if ((!lrc.trim() || !parseLrc(lrc).lines.length) && track.sourceId) {
      const fallback = await fetchCrossPlatformFallbackLyrics(track, signal);
      if (fallback.lrc.trim()) {
        lrc = fallback.lrc;
        translation = translation || fallback.trans;
      }
    }

    if (!lrc.trim()) return null;
    const parsed = mergeExtendedLyrics(parseLrc(lrc), translation);
    mergeExtendedLyrics(parsed, track.lyricsRomanization);
    if (parsed.lines.length) lyricCache.set(cacheKey, parsed);
    return parsed.lines.length ? parsed : null;
  }
}
