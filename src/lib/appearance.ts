import { useEffect, useState } from "react";
import inkIcon from "../assets/icons/ink.png";
import minimalIcon from "../assets/icons/minimal.png";
import simpleIcon from "../assets/icons/simple.png";

export type SurfacePreset = "ink-paper" | "obsidian" | "midnight" | "velvet" | "forest" | "charcoal" | "oled";
export type AccentMode = "dynamic" | "fixed";
export type LyricScale = "compact" | "normal" | "large";
export type AppIconStyle = "ink" | "minimal" | "simple";

export type AppearanceSettings = {
  surface: SurfacePreset;
  accentMode: AccentMode;
  accentColor: string;
  ambientGlow: boolean;
  reduceMotion: boolean;
  lyricScale: LyricScale;
  appIcon: AppIconStyle;
};

export const APP_ICON_PRESETS: Array<{
  id: AppIconStyle;
  label: string;
  desc: string;
  src: string;
}> = [
  { id: "ink", label: "水墨", desc: "飞白圆相 · 朱砂点睛", src: inkIcon },
  { id: "minimal", label: "经典", desc: "墨韵流波 · 留白写意", src: minimalIcon },
  { id: "simple", label: "简约", desc: "浓墨声柱 · 律动现代", src: simpleIcon },
];

export const SURFACE_PRESETS: Array<{
  id: SurfacePreset;
  label: string;
  bg: string;
  sidebarBg: string;
  tone: "light" | "dark";
  desc: string;
}> = [
  { id: "ink-paper", label: "宣纸水墨", bg: "#f4f1ea", sidebarBg: "rgba(235, 230, 219, 0.9)", tone: "light", desc: "东方浅色水墨" },
  { id: "obsidian", label: "深邃黑曜石", bg: "#0f1016", sidebarBg: "rgba(24, 25, 34, 0.86)", tone: "dark", desc: "经典深灰蓝" },
  { id: "midnight", label: "午夜墨蓝", bg: "#0c1424", sidebarBg: "rgba(18, 29, 50, 0.88)", tone: "dark", desc: "冷调海蓝" },
  { id: "velvet", label: "暮光紫韵", bg: "#141020", sidebarBg: "rgba(30, 23, 46, 0.88)", tone: "dark", desc: "深邃丝绒紫" },
  { id: "forest", label: "松影墨绿", bg: "#0d1715", sidebarBg: "rgba(19, 34, 30, 0.88)", tone: "dark", desc: "沉静冷绿" },
  { id: "charcoal", label: "暖炭灰", bg: "#17161a", sidebarBg: "rgba(32, 30, 36, 0.88)", tone: "dark", desc: "柔和护眼" },
  { id: "oled", label: "纯黑 OLED", bg: "#000000", sidebarBg: "rgba(14, 14, 18, 0.92)", tone: "dark", desc: "极致对比" },
];

export const ACCENT_SWATCHES: Array<{ name: string; color: string }> = [
  { name: "朱砂红", color: "#d63a3e" },
  { name: "苹果红", color: "#fa586a" },
  { name: "黛青蓝", color: "#3b6ea5" },
  { name: "松烟绿", color: "#2d7a64" },
  { name: "星云紫", color: "#8b5cf6" },
  { name: "琥珀金", color: "#d97706" },
];

export const DEFAULT_APPEARANCE: AppearanceSettings = {
  surface: "obsidian",
  accentMode: "dynamic",
  accentColor: "#d63a3e",
  ambientGlow: true,
  reduceMotion: false,
  lyricScale: "normal",
  appIcon: "ink",
};

const STORAGE_KEY = "mosheng.appearance.v1";

export function getAppIconSrc(style: AppIconStyle): string {
  return APP_ICON_PRESETS.find((item) => item.id === style)?.src ?? inkIcon;
}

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
      appIcon: APP_ICON_PRESETS.some((item) => item.id === saved.appIcon)
        ? saved.appIcon!
        : DEFAULT_APPEARANCE.appIcon,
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

export function useAppearance(): AppearanceSettings {
  const [settings, setSettings] = useState<AppearanceSettings>(() => loadAppearance());
  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<AppearanceSettings>).detail;
      setSettings(detail ?? loadAppearance());
    };
    window.addEventListener("mosheng:appearance-change", handler);
    return () => window.removeEventListener("mosheng:appearance-change", handler);
  }, []);
  return settings;
}

export function applyAppearanceToDocument(settings: AppearanceSettings, trackAccent: string): void {
  const root = document.documentElement;
  const surface = SURFACE_PRESETS.find((item) => item.id === settings.surface) ?? SURFACE_PRESETS[1];
  root.style.setProperty("--bg-base", surface.bg);
  root.style.setProperty("--sidebar-bg", surface.sidebarBg);
  root.style.setProperty(
    "--accent-dynamic",
    settings.accentMode === "fixed"
      ? settings.accentColor
      : surface.tone === "light"
        ? "#d63a3e"
        : trackAccent,
  );
  const scale = settings.lyricScale === "compact" ? "0.88" : settings.lyricScale === "large" ? "1.14" : "1";
  root.style.setProperty("--lyric-scale", scale);
  root.dataset.theme = surface.tone === "light" ? "ink-light" : "dark";
  root.dataset.ambient = settings.ambientGlow ? "on" : "off";
  root.dataset.reducedMotion = settings.reduceMotion ? "on" : "off";

  const iconHref = getAppIconSrc(settings.appIcon);
  let link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (!link) {
    link = document.createElement("link");
    link.rel = "icon";
    document.head.appendChild(link);
  }
  link.href = iconHref;
}
