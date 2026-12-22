import type { RawHsl } from "../types";

export const FALLBACK_ACCENT = "#fa586a";

export function clampTrackColor(raw: RawHsl): string {
  if (raw.s < 8) return FALLBACK_ACCENT;
  const saturation = Math.min(45, Math.max(20, raw.s));
  const lightness = Math.min(74, Math.max(62, raw.l));
  return `hsl(${raw.h}, ${saturation}%, ${lightness}%)`;
}

export function colorLabel(raw: RawHsl): string {
  if (raw.s < 8) return `兜底 ${FALLBACK_ACCENT}`;
  const saturation = Math.min(45, Math.max(20, raw.s));
  const lightness = Math.min(74, Math.max(62, raw.l));
  return `hsl(${raw.h}, ${saturation}%, ${lightness}%)`;
}

export function parseTime(value: string): number {
  const [minutes, seconds] = value.split(":").map(Number);
  return (minutes || 0) * 60 + (seconds || 0);
}

export function formatTime(totalSeconds: number): string {
  const safeSeconds = Number.isFinite(totalSeconds)
    ? Math.max(0, Math.floor(totalSeconds))
    : 0;
  const minutes = Math.floor(safeSeconds / 60);
  const seconds = safeSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}
