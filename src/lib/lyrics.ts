import { request } from "./http";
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

    if (track.sourceId !== "kw") return null;
    const songmid = String(track.musicInfo?.songmid ?? "").replace(/^MUSIC_/, "");
    if (!songmid) return null;

    const url = `https://m.kuwo.cn/newh5/singles/songinfoandlrc?musicId=${encodeURIComponent(songmid)}`;
    const response = await request(url, { signal });
    if (!response.ok) return null;
    const lrc = kuwoResponseToLrc(await response.json());
    const parsed = lrc ? mergeExtendedLyrics(parseLrc(lrc), track.lyricsTranslation) : null;
    if (parsed) mergeExtendedLyrics(parsed, track.lyricsRomanization);
    if (parsed?.lines.length) lyricCache.set(cacheKey, parsed);
    return parsed;
  }
}
