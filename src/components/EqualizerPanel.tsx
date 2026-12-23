import { useEffect, useState } from "react";
import { usePlayer } from "../state/player";
import { EQ_FREQUENCIES } from "../lib/audioEngine";
import {
  EQ_PRESETS,
  REVERB_MODES,
  formatFrequency,
} from "../lib/soundEffects";
import { EqualizerIcon } from "./Icons";

export function EqualizerPanel() {
  const { state, dispatch } = usePlayer();
  const sound = state.sound;
  const [savingPreset, setSavingPreset] = useState(false);
  const [presetName, setPresetName] = useState("");

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && sound.eqOpen) {
        dispatch({ type: "toggleEq" });
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [dispatch, sound.eqOpen]);

  if (!sound.eqOpen) return null;

  const reverbDisabled = sound.reverbMode === "none";

  function savePreset() {
    dispatch({ type: "saveEqPreset", name: presetName });
    setPresetName("");
    setSavingPreset(false);
  }

  return (
    <>
      <div
        className="fixed inset-0 z-40 bg-black/55 backdrop-blur-[2px]"
        onMouseDown={() => dispatch({ type: "toggleEq" })}
        aria-hidden="true"
      />
      <section className="eq-panel" aria-label="音效与均衡器">
        <header className="eq-panel-header">
          <div className="flex min-w-0 items-center gap-3">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-white/10 bg-white/[0.07] accent-text">
              <EqualizerIcon className="h-4.5 w-4.5" />
            </span>
            <div className="min-w-0">
              <h3 className="truncate text-sm font-medium text-white">声音与音效</h3>
              <p className="mt-0.5 truncate text-[11px] text-white/40">
                {sound.preset === "自定义" ? "自定义曲线" : sound.preset}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => dispatch({ type: "toggleEq" })}
            className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-lg leading-none text-white/55 transition hover:bg-white/10 hover:text-white"
            aria-label="关闭声音与音效"
            title="关闭"
          >
            ×
          </button>
        </header>

        <div className="eq-panel-body">
          <div className="min-w-0 space-y-5 md:border-r md:border-dashed md:border-white/10 md:pr-6">
            <div>
              <div className="mb-3 flex items-center justify-between gap-3">
                <h4 className="text-xs font-medium text-white/85">环境混响音效</h4>
                <button
                  type="button"
                  onClick={() => dispatch({ type: "setReverbMode", mode: "none" })}
                  className="rounded-md px-2 py-1 text-[11px] text-white/45 transition hover:bg-white/10 hover:text-white"
                >
                  重置
                </button>
              </div>
              <div className="eq-mode-grid">
                {REVERB_MODES.map((mode) => {
                  const checked = sound.reverbMode === mode.id;
                  return (
                    <label key={mode.id} className="eq-mode-option">
                      <input
                        type="radio"
                        name="mosheng-reverb-mode"
                        checked={checked}
                        onChange={() => dispatch({ type: "setReverbMode", mode: mode.id })}
                        className="sr-only"
                      />
                      <span className={`eq-check ${checked ? "checked" : ""}`} aria-hidden="true">
                        {checked ? "✓" : ""}
                      </span>
                      <span className="truncate">{mode.name}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="space-y-3">
              <EffectSlider
                label="原始音频增益"
                value={sound.inputGain}
                min={0}
                max={200}
                step={1}
                suffix="%"
                onChange={(value) => dispatch({ type: "setInputGain", value })}
              />
              <EffectSlider
                label="环境音效增益"
                value={sound.reverb}
                min={0}
                max={100}
                step={1}
                suffix="%"
                disabled={reverbDisabled}
                onChange={(value) => dispatch({ type: "setReverb", value })}
              />
            </div>

            <div className="border-t border-white/[0.08] pt-4">
              <div className="mb-3 flex items-center justify-between gap-3">
                <h4 className="text-xs font-medium text-white/85">音调升降调节</h4>
                <button
                  type="button"
                  onClick={() => dispatch({ type: "setPitch", value: 1 })}
                  className="rounded-md px-2 py-1 text-[11px] text-white/45 transition hover:bg-white/10 hover:text-white"
                >
                  重置
                </button>
              </div>
              <EffectSlider
                label="播放倍率"
                value={sound.pitch}
                min={0.5}
                max={1.5}
                step={0.01}
                suffix="x"
                decimals={2}
                onChange={(value) => dispatch({ type: "setPitch", value })}
              />
            </div>

            <div className="border-t border-white/[0.08] pt-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h4 className="text-xs font-medium text-white/85">3D 立体环绕</h4>
                  <p className="mt-0.5 text-[10px] text-white/35">耳机聆听</p>
                </div>
                <Toggle
                  checked={sound.surroundEnabled}
                  onChange={() => dispatch({ type: "toggleSurround" })}
                  label="启用 3D 立体环绕"
                />
              </div>
              <div className={`mt-3 space-y-3 transition ${sound.surroundEnabled ? "" : "pointer-events-none opacity-35"}`}>
                <EffectSlider
                  label="环绕速度"
                  value={sound.surroundSpeed}
                  min={20}
                  max={100}
                  step={1}
                  suffix=""
                  disabled={!sound.surroundEnabled}
                  onChange={(value) => dispatch({ type: "setSurroundSpeed", value })}
                />
                <EffectSlider
                  label="声音距离"
                  value={sound.surroundRadius}
                  min={1}
                  max={30}
                  step={1}
                  suffix=""
                  disabled={!sound.surroundEnabled}
                  onChange={(value) => dispatch({ type: "setSurroundRadius", value })}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 border-t border-white/[0.08] pt-4 sm:grid-cols-2">
              <EffectSlider
                label="低音增强"
                value={sound.bass}
                min={-12}
                max={12}
                step={1}
                suffix="dB"
                onChange={(value) => dispatch({ type: "setBass", value })}
              />
              <EffectSlider
                label="声场宽度"
                value={sound.width}
                min={-100}
                max={100}
                step={1}
                suffix="%"
                onChange={(value) => dispatch({ type: "setWidth", value })}
              />
              <Toggle
                checked={sound.loudness}
                onChange={() => dispatch({ type: "toggleLoudness" })}
                label="响度均衡"
                compact
              />
              <Toggle
                checked={sound.bypass}
                onChange={() => dispatch({ type: "toggleBypass" })}
                label="纯净原声"
                compact
              />
            </div>
          </div>

          <div className="min-w-0">
            <div className="mb-3 flex items-center justify-between gap-3">
              <div>
                <h4 className="text-xs font-medium text-white/85">均衡器</h4>
                <p className="mt-0.5 text-[10px] text-white/35">10 段 · ±15dB</p>
              </div>
              <button
                type="button"
                onClick={() => dispatch({ type: "resetEq" })}
                className="rounded-md px-2 py-1 text-[11px] text-white/45 transition hover:bg-white/10 hover:text-white"
              >
                重置
              </button>
            </div>

            <div className="eq-band-grid">
              {EQ_FREQUENCIES.map((frequency, index) => (
                <label key={frequency} className="eq-band-row">
                  <span className="w-9 shrink-0 font-mono text-[10px] text-white/45">
                    {formatFrequency(frequency)}
                  </span>
                  <input
                    aria-label={`${frequency}Hz 均衡器`}
                    type="range"
                    min={-15}
                    max={15}
                    step={1}
                    value={sound.eq[index] ?? 0}
                    onChange={(event) =>
                      dispatch({ type: "setEqBand", index, value: Number(event.target.value) })
                    }
                    className="eq-range min-w-0 flex-1"
                  />
                  <span className="w-11 shrink-0 text-right font-mono text-[10px] tabular-nums accent-text">
                    {(sound.eq[index] ?? 0) > 0 ? "+" : ""}
                    {sound.eq[index] ?? 0}dB
                  </span>
                </label>
              ))}
            </div>

            <div className="mt-5 border-t border-white/[0.08] pt-4">
              <div className="mb-2.5 flex items-center justify-between gap-3">
                <h5 className="text-[11px] font-medium text-white/55">预设</h5>
                <button
                  type="button"
                  onClick={() => setSavingPreset((value) => !value)}
                  className="grid h-7 w-7 place-items-center rounded-md border border-white/10 bg-white/[0.06] text-sm text-white/55 transition hover:bg-white/10 hover:text-white"
                  aria-label="保存当前均衡器预设"
                  title="保存当前预设"
                >
                  +
                </button>
              </div>

              {savingPreset ? (
                <div className="mb-3 flex gap-2">
                  <input
                    autoFocus
                    value={presetName}
                    onChange={(event) => setPresetName(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") savePreset();
                      if (event.key === "Escape") setSavingPreset(false);
                    }}
                    maxLength={24}
                    placeholder="预设名称"
                    className="min-w-0 flex-1 rounded-md border border-white/10 bg-black/20 px-2.5 py-1.5 text-xs text-white outline-none placeholder:text-white/30 focus:border-white/25"
                  />
                  <button
                    type="button"
                    onClick={savePreset}
                    className="rounded-md border border-white/10 bg-white/[0.08] px-3 text-xs text-white/75 transition hover:bg-white/15 hover:text-white"
                  >
                    保存
                  </button>
                </div>
              ) : null}

              <div className="eq-preset-grid group">
                {[...EQ_PRESETS, ...sound.customEqPresets].map((preset) => (
                  <span key={`${preset.id}-${preset.name}`} className="relative inline-flex">
                    <button
                      type="button"
                      onClick={() => dispatch({ type: "setPreset", preset: preset.name })}
                      className={`eq-preset ${sound.preset === preset.name ? "active" : ""}`}
                    >
                      {preset.name}
                    </button>
                    {sound.customEqPresets.some((item) => item.id === preset.id) ? (
                      <button
                        type="button"
                        onClick={() => dispatch({ type: "removeEqPreset", id: preset.id })}
                        className="absolute -right-1 -top-1 grid h-4 w-4 place-items-center rounded-full bg-[#34343c] text-[11px] leading-none text-white/65 opacity-0 transition hover:bg-[#4a4a55] hover:text-white focus-visible:opacity-100 group-hover:opacity-100"
                        aria-label={`删除预设 ${preset.name}`}
                        title="删除预设"
                      >
                        ×
                      </button>
                    ) : null}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}

function EffectSlider({
  label,
  value,
  min,
  max,
  step,
  suffix,
  decimals = 0,
  disabled = false,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  suffix: string;
  decimals?: number;
  disabled?: boolean;
  onChange: (value: number) => void;
}) {
  return (
    <label className={`block ${disabled ? "opacity-40" : ""}`}>
      <span className="mb-1.5 flex items-center justify-between gap-3 text-[11px] text-white/55">
        <span>{label}</span>
        <span className="font-mono tabular-nums accent-text">
          {value.toFixed(decimals)}
          {suffix}
        </span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(Number(event.target.value))}
        className="sound-range"
      />
    </label>
  );
}

function Toggle({
  checked,
  onChange,
  label,
  compact = false,
}: {
  checked: boolean;
  onChange: () => void;
  label: string;
  compact?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={onChange}
      className={`flex w-full items-center justify-between gap-3 rounded-md border border-white/10 bg-white/[0.055] text-left transition hover:bg-white/[0.09] ${compact ? "px-2.5 py-2" : "px-3 py-2.5"}`}
    >
      <span className="min-w-0 truncate text-[11px] text-white/70">{label}</span>
      <span className={`h-4 w-7 shrink-0 rounded-full p-0.5 transition ${checked ? "accent-bg" : "bg-white/15"}`}>
        <span className={`block h-3 w-3 rounded-full bg-white transition ${checked ? "translate-x-3" : ""}`} />
      </span>
    </button>
  );
}
