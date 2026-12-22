import { useState } from "react";
import { usePlayer } from "../state/player";
import { VolumeIcon } from "./Icons";

export function VolumeControl({ compact = false }: { compact?: boolean }) {
  const { state, dispatch } = usePlayer();
  const { volume, muted } = state.sound;
  const [expanded, setExpanded] = useState(false);
  const level = muted || volume === 0 ? 0 : volume < 0.34 ? 1 : volume < 0.67 ? 2 : 3;
  const percent = Math.round(volume * 100);

  function adjust(delta: number) {
    dispatch({ type: "setVolume", volume: volume + delta });
  }

  return (
    <div
      className={`volume-control ${compact ? "volume-control-compact" : ""} ${expanded ? "expanded" : ""}`}
      onMouseEnter={() => setExpanded(true)}
      onMouseLeave={() => setExpanded(false)}
      onWheel={(event) => {
        event.stopPropagation();
        adjust(event.deltaY < 0 ? 0.02 : -0.02);
      }}
    >
      <button
        type="button"
        aria-label={muted ? "取消静音" : `音量 ${percent}%`}
        aria-pressed={muted}
        onClick={() => dispatch({ type: "toggleMute" })}
        onFocus={() => setExpanded(true)}
        onBlur={() => setExpanded(false)}
        className="rounded-full p-2 text-white/70 transition hover:bg-white/10 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#fa586a]"
      >
        <VolumeIcon className="h-5 w-5" level={level} muted={muted} />
      </button>
      <div className="volume-popover" aria-hidden={!expanded}>
        <span className="volume-value tabular-nums">{muted ? "静音" : `${percent}%`}</span>
        <input
          aria-label="音量"
          type="range"
          min={0}
          max={1}
          step={0.01}
          value={muted ? 0 : volume}
          onChange={(event) => dispatch({ type: "setVolume", volume: Number(event.target.value) })}
          className="volume-range"
        />
      </div>
    </div>
  );
}
