import { usePlayer } from "../state/player";
import { VolumeIcon } from "./Icons";

export function VolumeControl({ compact = false }: { compact?: boolean }) {
  const { state, dispatch } = usePlayer();
  const { volume, muted } = state.sound;
  const level = muted || volume === 0 ? 0 : volume < 0.34 ? 1 : volume < 0.67 ? 2 : 3;
  const percent = Math.round(volume * 100);

  function adjust(delta: number) {
    dispatch({ type: "setVolume", volume: volume + delta });
  }

  return (
    <div
      className="inline-flex items-center gap-1.5"
      onWheel={(event) => {
        event.stopPropagation();
        adjust(event.deltaY < 0 ? 0.03 : -0.03);
      }}
    >
      <button
        type="button"
        aria-label={muted ? "取消静音" : `音量 ${percent}%`}
        aria-pressed={muted}
        onClick={() => dispatch({ type: "toggleMute" })}
        className="rounded-full p-2 text-white/65 transition hover:bg-white/10 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#fa586a]"
      >
        <VolumeIcon className="h-4 w-4" level={level} muted={muted} />
      </button>
      <input
        aria-label="音量"
        type="range"
        min={0}
        max={1}
        step={0.01}
        value={muted ? 0 : volume}
        onChange={(event) => dispatch({ type: "setVolume", volume: Number(event.target.value) })}
        className={`sound-range hidden lg:block ${compact ? "!w-20" : "!w-24"}`}
      />
    </div>
  );
}
