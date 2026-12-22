import { Panel } from "../../../components/common/Panel";
import {
  ACCENT_SWATCHES,
  APP_ICON_PRESETS,
  DEFAULT_APPEARANCE,
  SURFACE_PRESETS,
  saveAppearance,
  useAppearance,
  type AppearanceSettings,
  type LyricScale,
} from "../../../lib/appearance";
import { usePlayer } from "../../../state/player";

const LYRIC_SCALES: Array<{ id: LyricScale; label: string }> = [
  { id: "compact", label: "紧凑" },
  { id: "normal", label: "标准" },
  { id: "large", label: "偏大" },
];

export function AppearancePanel() {
  const { dispatch } = usePlayer();
  const settings = useAppearance();

  function update(patch: Partial<AppearanceSettings>) {
    saveAppearance({ ...settings, ...patch });
  }

  function reset() {
    saveAppearance(DEFAULT_APPEARANCE);
    dispatch({ type: "showToast", message: "已恢复默认外观设置" });
  }

  return (
    <Panel className="mt-5 p-5" label="外观设置">
      <div className="flex items-end justify-between gap-3">
        <div>
          <div className="text-sm font-medium text-white">外观与显示</div>
          <div className="mt-1 text-xs text-white/45">切换水墨/深色主题、应用图标风格、主题色与歌词字号</div>
        </div>
        <button
          type="button"
          onClick={reset}
          className="shrink-0 whitespace-nowrap text-[11px] text-white/45 transition hover:text-white"
        >
          恢复默认
        </button>
      </div>

      <div className="mt-5 space-y-5">
        <div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-white/60">应用图标风格</span>
            <span className="text-[10px] text-white/35">实时切换应用内图标与标签页图标</span>
          </div>
          <div className="mt-2.5 grid grid-cols-3 gap-2.5">
            {APP_ICON_PRESETS.map((item) => {
              const active = settings.appIcon === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    update({ appIcon: item.id });
                    dispatch({ type: "showToast", message: `已切换为「${item.label}」图标` });
                  }}
                  className={`flex flex-col items-center gap-2 rounded-xl border p-3 text-center transition ${
                    active
                      ? "border-[var(--accent-dynamic)] bg-white/[0.1]"
                      : "border-white/10 bg-white/[0.03] hover:border-white/20 hover:bg-white/[0.06]"
                  }`}
                >
                  <img
                    src={item.src}
                    alt={item.label}
                    className="h-12 w-12 rounded-xl border border-black/10 object-cover shadow-md"
                  />
                  <div>
                    <div className="text-xs font-medium text-white">{item.label}</div>
                    <div className="mt-0.5 text-[10px] text-white/40">{item.desc}</div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="border-t border-white/[0.07] pt-4">
          <div className="text-xs text-white/60">主题配色</div>
          <div className="mt-2.5 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            {SURFACE_PRESETS.map((item) => {
              const active = settings.surface === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => update({ surface: item.id })}
                  className={`flex items-center gap-2.5 rounded-xl border p-2.5 text-left transition ${
                    active
                      ? "border-[var(--accent-dynamic)] bg-white/[0.1]"
                      : "border-white/10 bg-white/[0.03] hover:border-white/20 hover:bg-white/[0.06]"
                  }`}
                >
                  <span
                    className="h-6 w-6 shrink-0 rounded-lg border border-black/20 ring-1 ring-white/20"
                    style={{ backgroundColor: item.bg }}
                  />
                  <span className="min-w-0">
                    <span className="block truncate text-xs font-medium text-white">{item.label}</span>
                    <span className="block truncate text-[10px] text-white/40">{item.desc}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="border-t border-white/[0.07] pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-white/60">主题强调色</span>
            <div className="inline-flex rounded-full border border-white/10 bg-white/[0.05] p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => update({ accentMode: "dynamic" })}
                className={`rounded-full px-2.5 py-1 transition ${
                  settings.accentMode === "dynamic" ? "bg-white/15 text-white" : "text-white/50 hover:text-white"
                }`}
              >
                跟随封面
              </button>
              <button
                type="button"
                onClick={() => update({ accentMode: "fixed" })}
                className={`rounded-full px-2.5 py-1 transition ${
                  settings.accentMode === "fixed" ? "bg-white/15 text-white" : "text-white/50 hover:text-white"
                }`}
              >
                固定配色
              </button>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            {ACCENT_SWATCHES.map((swatch) => {
              const selected = settings.accentMode === "fixed" && settings.accentColor === swatch.color;
              return (
                <button
                  key={swatch.color}
                  type="button"
                  onClick={() => update({ accentMode: "fixed", accentColor: swatch.color })}
                  className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs transition ${
                    selected
                      ? "border-white/40 bg-white/[0.14] text-white"
                      : "border-white/10 bg-white/[0.04] text-white/65 hover:border-white/25 hover:text-white"
                  }`}
                >
                  <span
                    className="h-3 w-3 rounded-full ring-1 ring-black/15"
                    style={{ backgroundColor: swatch.color }}
                  />
                  <span>{swatch.name}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid gap-3 border-t border-white/[0.07] pt-4 sm:grid-cols-2">
          <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-white/[0.03] px-3.5 py-3">
            <span>
              <span className="block text-xs font-medium text-white/90">动态封面氛围光</span>
              <span className="mt-0.5 block text-[11px] text-white/40">播放页液态背景与顶部环境微光</span>
            </span>
            <input
              type="checkbox"
              checked={settings.ambientGlow}
              onChange={(event) => update({ ambientGlow: event.target.checked })}
              className="h-4 w-4 shrink-0 accent-[#fa586a]"
            />
          </label>

          <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-white/[0.03] px-3.5 py-3">
            <span>
              <span className="block text-xs font-medium text-white/90">减弱动态效果</span>
              <span className="mt-0.5 block text-[11px] text-white/40">关闭背景呼吸与过渡动效，更省电</span>
            </span>
            <input
              type="checkbox"
              checked={settings.reduceMotion}
              onChange={(event) => update({ reduceMotion: event.target.checked })}
              className="h-4 w-4 shrink-0 accent-[#fa586a]"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.07] pt-4">
          <div>
            <div className="text-xs text-white/85">歌词字号</div>
            <div className="mt-0.5 text-[11px] text-white/40">调整正在播放与详情页的歌词显示大小</div>
          </div>
          <div className="inline-flex rounded-full border border-white/10 bg-white/[0.05] p-0.5 text-xs">
            {LYRIC_SCALES.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => update({ lyricScale: item.id })}
                className={`rounded-full px-3 py-1 transition ${
                  settings.lyricScale === item.id ? "bg-white/15 text-white" : "text-white/50 hover:text-white"
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </Panel>
  );
}
