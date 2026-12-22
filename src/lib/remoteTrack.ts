import type { SearchResult } from "./searchKernel";
import type { Track } from "../types";

function normalizeCover(url?: string): string | undefined {
  if (!url) return undefined;
  if (url.startsWith("//")) return `https:${url}`;
  if (/^https?:\/\//i.test(url)) return url;
  if (url.startsWith("/")) return `https://img.kuwo.cn${url}`;
  return `https://img.kuwo.cn/${url}`;
}

export function remoteResultToTrack(result: SearchResult): Track {
  const hue = Math.abs(
    [...result.id].reduce((value, char) => (value * 31 + char.charCodeAt(0)) % 360, 0),
  );
  return {
    id: result.id,
    sourceId: result.sourceId,
    musicInfo: result.musicInfo,
    imageUrl: normalizeCover(result.imageUrl),
    title: result.title,
    artist: result.artist,
    album: result.album,
    duration: result.duration,
    current: "0:00",
    source: `${result.source} · 在线`,
    rawHsl: { h: hue, s: 68, l: 46 },
    cover: `linear-gradient(135deg, hsl(${hue} 58% 38%), hsl(${(hue + 42) % 360} 62% 22%))`,
    lyrics: [],
  };
}
