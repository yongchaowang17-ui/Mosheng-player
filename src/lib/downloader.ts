import { invoke } from "@tauri-apps/api/core";
import { recordDownload } from "./downloadHistory";
import { isPageResource, isTauriRuntime, request } from "./http";
import { loadPreferredQuality } from "./playbackPrefs";
import {
  CacheSourceProvider,
  LocalSourceProvider,
  RemoteSourceProvider,
  ScriptSourceProvider,
  SourceKernel,
  type ResolvableTrack,
} from "./sourceResolver";
import type { SourceConfig } from "../types";

export type DownloadableTrack = ResolvableTrack & {
  title: string;
  artist: string;
  album?: string;
  imageUrl?: string;
  duration?: string;
};

function sanitizeName(value: string): string {
  return value.replace(/[\\/:*?"<>|]/g, "_").trim() || "mosheng-track";
}

function inferExt(url: string, mime?: string | null): string {
  const ct = (mime ?? "").toLowerCase();
  if (ct.includes("flac")) return "flac";
  if (ct.includes("mp4") || ct.includes("m4a") || ct.includes("aac")) return "m4a";
  if (ct.includes("ogg")) return "ogg";
  if (ct.includes("wav")) return "wav";
  const clean = url.split("?")[0].toLowerCase();
  for (const ext of ["flac", "m4a", "ogg", "wav", "mp3"]) {
    if (clean.endsWith(`.${ext}`)) return ext;
  }
  return "mp3";
}

function createKernel(sources: SourceConfig[]): SourceKernel {
  const remoteProviders = sources
    .filter((source) => source.enabled && source.kind !== "local")
    .map((source) =>
      source.kind === "script"
        ? new ScriptSourceProvider(
            { id: source.id, name: source.name, script: source.script, scriptUrl: source.scriptUrl },
            source.priority,
          )
        : new RemoteSourceProvider(source.id, source.priority, async (track, options, signal) => {
            const endpoint = new URL(source.endpoint, window.location.href);
            endpoint.searchParams.set("id", track.id);
            if (options.quality) endpoint.searchParams.set("quality", options.quality);
            const response = await request(endpoint, {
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
}

export async function downloadTrack(
  track: DownloadableTrack,
  sources: SourceConfig[],
): Promise<string> {
  const quality = loadPreferredQuality();
  const kernel = createKernel(sources);
  const resolved = await kernel.resolve(track, { quality });
  const absoluteUrl = new URL(resolved.url, window.location.href).href;
  const baseName = sanitizeName(
    track.artist ? `${track.artist} - ${track.title}` : track.title,
  );

  const isAndroid = typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent);

  if (isTauriRuntime() && !isAndroid && /^https?:\/\//i.test(absoluteUrl) && !isPageResource(absoluteUrl)) {
    const savedPath = await invoke<string>("download_track_to_music", {
      url: absoluteUrl,
      filename: baseName,
    });
    const fileName = savedPath.split(/[/\\]/).pop() || `${baseName}.mp3`;
    recordDownload({
      id: track.id,
      title: track.title,
      artist: track.artist,
      album: track.album || "",
      imageUrl: track.imageUrl,
      duration: track.duration,
      quality,
      fileName,
      filePath: savedPath,
      downloadedAt: Date.now(),
    });
    return `已保存到 ${savedPath}`;
  }

  const fetchUrl =
    !isTauriRuntime() && /^https?:\/\//i.test(absoluteUrl) && !isPageResource(absoluteUrl)
      ? `${window.location.origin}/__proxy/audio?target=${encodeURIComponent(absoluteUrl)}`
      : absoluteUrl;

  const response = await request(fetchUrl);
  if (!response.ok) throw new Error(`下载失败（HTTP ${response.status}）`);
  const blob = await response.blob();
  const ext = inferExt(absoluteUrl, response.headers.get("content-type"));
  const fileName = `${baseName}.${ext}`;
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
  recordDownload({
    id: track.id,
    title: track.title,
    artist: track.artist,
    album: track.album || "",
    imageUrl: track.imageUrl,
    duration: track.duration,
    quality,
    fileName,
    downloadedAt: Date.now(),
  });
  return `已开始下载：${fileName}`;
}
