import type { SearchResult } from "./searchKernel";
import type { Track } from "../types";

function normalizeCover(url?: string, sourceId?: string): string | undefined {
  const value = url?.trim();
  if (!value) return undefined;
  if (value.startsWith("//")) return `https:${value}`;
  if (/^https?:\/\//i.test(value)) {
    return value.replace("{size}", "400").replace(/^http:\/\//i, "https://");
  }
  if (sourceId === "mg") {
    return value.startsWith("/")
      ? `https://d.musicapp.migu.cn${value}`
      : `https://d.musicapp.migu.cn/${value}`;
  }
  if (sourceId === "kw") {
    if (value.startsWith("/")) return `https://img2.kuwo.cn${value}`;
    return `https://img2.kuwo.cn/star/albumcover/${value.replace(/^120\//, "500/")}`;
  }
  return value.startsWith("/") ? `https://img2.kuwo.cn${value}` : `https://img2.kuwo.cn/${value}`;
}

export function remoteResultToTrack(result: SearchResult): Track {
  const hue = Math.abs(
    [...result.id].reduce((value, char) => (value * 31 + char.charCodeAt(0)) % 360, 0),
  );
  return {
    id: result.id,
    sourceId: result.sourceId,
    musicInfo: result.musicInfo,
    imageUrl: normalizeCover(result.imageUrl, result.sourceId),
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
