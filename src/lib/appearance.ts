export type SurfacePreset = "obsidian" | "midnight" | "oled" | "charcoal";
export type AccentMode = "dynamic" | "fixed";
export type LyricScale = "compact" | "normal" | "large";

export type AppearanceSettings = {
  surface: SurfacePreset;
  accentMode: AccentMode;
  accentColor: string;
  ambientGlow: boolean;
  reduceMotion: boolean;
  lyricScale: LyricScale;
};

export const SURFACE_PRESETS: Array<{ id: SurfacePreset; label: string; bg: string; desc: string }> = [
  { id: "obsidian", label: "深邃黑曜石", bg: "#0b0b0f", desc: "默认深色" },
  { id: "midnight", label: "午夜墨蓝", bg: "#0a101d", desc: "冷调夜色" },
  { id: "oled", label: "纯黑 OLED", bg: "#000000", desc: "极致对比" },
  { id: "charcoal", label: "暖炭灰", bg: "#141316", desc: "柔和护眼" },
];

export const ACCENT_SWATCHES: Array<{ name: string; color: string }> = [
  { name: "苹果红", color: "#fa586a" },
  { name: "曜石蓝", color: "#3b82f6" },
  { name: "星云紫", color: "#a855f7" },
  { name: "翡翠绿", color: "#10b981" },
  { name: "琥珀金", color: "#f59e0b" },
  { name: "极简银", color: "#e4e4e7" },
];

export const DEFAULT_APPEARANCE: AppearanceSettings = {
  surface: "obsidian",
  accentMode: "dynamic",
  accentColor: "#fa586a",
  ambientGlow: true,
  reduceMotion: false,
  lyricScale: "normal",
};

const STORAGE_KEY = "mosheng.appearance.v1";

export function loadAppearance(): AppearanceSettings {
  if (typeof window === "undefined") return DEFAULT_APPEARANCE;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_APPEARANCE;
    const saved = JSON.parse(raw) as Partial<AppearanceSettings>;
    return {
      ...DEFAULT_APPEARANCE,
      ...saved,
      surface: SURFACE_PRESETS.some((item) => item.id === saved.surface)
        ? saved.surface!
        : DEFAULT_APPEARANCE.surface,
      accentMode: saved.accentMode === "fixed" ? "fixed" : "dynamic",
      accentColor: typeof saved.accentColor === "string" && saved.accentColor.startsWith("#")
        ? saved.accentColor
        : DEFAULT_APPEARANCE.accentColor,
      ambientGlow: typeof saved.ambientGlow === "boolean" ? saved.ambientGlow : DEFAULT_APPEARANCE.ambientGlow,
      reduceMotion: typeof saved.reduceMotion === "boolean" ? saved.reduceMotion : DEFAULT_APPEARANCE.reduceMotion,
      lyricScale: saved.lyricScale === "compact" || saved.lyricScale === "large" ? saved.lyricScale : "normal",
    };
  } catch {
    return DEFAULT_APPEARANCE;
  }
}

export function saveAppearance(next: AppearanceSettings): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage failures
  }
  window.dispatchEvent(new CustomEvent<AppearanceSettings>("mosheng:appearance-change", { detail: next }));
}

export function applyAppearanceToDocument(settings: AppearanceSettings, trackAccent: string): void {
  const root = document.documentElement;
  const surface = SURFACE_PRESETS.find((item) => item.id === settings.surface) ?? SURFACE_PRESETS[0];
  root.style.setProperty("--bg-base", surface.bg);
  root.style.setProperty(
    "--accent-dynamic",
    settings.accentMode === "fixed" ? settings.accentColor : trackAccent,
  );
  const scale = settings.lyricScale === "compact" ? "0.88" : settings.lyricScale === "large" ? "1.14" : "1";
  root.style.setProperty("--lyric-scale", scale);
  root.dataset.ambient = settings.ambientGlow ? "on" : "off";
  root.dataset.reducedMotion = settings.reduceMotion ? "on" : "off";
}
