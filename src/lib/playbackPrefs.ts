import { useEffect, useState } from "react";

export type AudioQuality = "128k" | "320k" | "flac" | "flac24bit";

export const AUDIO_QUALITY_OPTIONS: Array<{
  id: AudioQuality;
  label: string;
  desc: string;
}> = [
  { id: "128k", label: "标准 128k", desc: "流畅省流量" },
  { id: "320k", label: "高品 320k", desc: "均衡清晰" },
  { id: "flac", label: "无损 FLAC", desc: "CD 级无损" },
  { id: "flac24bit", label: "Hi-Res", desc: "母带高解析" },
];

const QUALITY_KEY = "mosheng.playback.quality.v1";

export function loadPreferredQuality(): AudioQuality {
  try {
    const raw = window.localStorage.getItem(QUALITY_KEY);
    if (raw === "128k" || raw === "320k" || raw === "flac" || raw === "flac24bit") {
      return raw;
    }
  } catch {
    // ignore storage errors
  }
  return "320k";
}

export function savePreferredQuality(quality: AudioQuality): void {
  try {
    window.localStorage.setItem(QUALITY_KEY, quality);
  } catch {
    // ignore storage errors
  }
  window.dispatchEvent(new CustomEvent<AudioQuality>("mosheng:quality-change", { detail: quality }));
}

export function usePreferredQuality(): [AudioQuality, (next: AudioQuality) => void] {
  const [quality, setQuality] = useState<AudioQuality>(loadPreferredQuality);

  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<AudioQuality>).detail;
      setQuality(detail ?? loadPreferredQuality());
    };
    window.addEventListener("mosheng:quality-change", handler);
    return () => window.removeEventListener("mosheng:quality-change", handler);
  }, []);

  const update = (next: AudioQuality) => {
    setQuality(next);
    savePreferredQuality(next);
  };

  return [quality, update];
}
