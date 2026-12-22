import { formatTime, parseTime } from "../lib/color";
import { audioEngine } from "../lib/audioEngine";
import { usePlayer } from "../state/player";
import { EqualizerIcon, NextIcon, PauseIcon, PlayIcon, PreviousIcon, QueueIcon } from "./Icons";
import { VolumeControl } from "./VolumeControl";

export function FloatingPlayer({ visible }: { visible: boolean }) {
  const { state, dispatch, currentTrack } = usePlayer();
  const duration = state.audioDuration || parseTime(currentTrack.duration);
  const progress = duration > 0 ? (state.elapsed / duration) * 100 : 0;

  return (
    <footer
      className={`floating-bar ${visible ? "visible" : ""}`}
      aria-hidden={!visible}
      onClick={(event) => {
        const target = event.target as HTMLElement;
        if (target.closest("button, input, [role='button']")) return;
        dispatch({ type: "setView", view: "flow" });
      }}
    >
      <div className="flex min-w-0 items-center gap-3.5">
        <div
          role="button"
          tabIndex={0}
          aria-label="打开正在播放"
          onClick={() => dispatch({ type: "setView", view: "flow" })}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              dispatch({ type: "setView", view: "flow" });
            }
          }}
          className="h-11 w-11 shrink-0 cursor-pointer overflow-hidden rounded border border-white/10 transition hover:border-white/30"
          style={{ background: currentTrack.cover }}
        >
          {currentTrack.imageUrl ? (
            <img
              key={currentTrack.imageUrl}
              src={currentTrack.imageUrl}
              alt=""
              className="h-full w-full object-cover"
              onError={(event) => {
                event.currentTarget.style.display = "none";
              }}
            />
          ) : null}
        </div>
        <div className="min-w-0 cursor-pointer">
          <div className="truncate text-sm font-medium text-white">{currentTrack.title}</div>
          <div className="truncate text-xs text-white/45">{currentTrack.artist}</div>
        </div>
      </div>

      <div className="flex min-w-0 max-w-lg flex-1 items-center gap-3 px-4">
        <button
          type="button"
          aria-label="上一首"
          onClick={() => dispatch({ type: "prevTrack" })}
          className="text-white/55 transition hover:text-white"
        >
          <PreviousIcon className="h-4 w-4" />
        </button>
        <button
          type="button"
          aria-label={state.isPlaying ? "暂停" : "播放"}
          onClick={() => dispatch({ type: "togglePlay" })}
          className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-[#0b0b0f]"
        >
          {state.isPlaying ? <PauseIcon className="h-3.5 w-3.5" /> : <PlayIcon className="ml-0.5 h-3.5 w-3.5" />}
        </button>
        <button
          type="button"
          aria-label="下一首"
          onClick={() => dispatch({ type: "nextTrack" })}
          className="text-white/55 transition hover:text-white"
        >
          <NextIcon className="h-4 w-4" />
        </button>
        <div
          className="ml-2 hidden min-w-0 flex-1 cursor-pointer overflow-hidden rounded-full bg-white/15 sm:block"
          onClick={(event) => {
            const rect = event.currentTarget.getBoundingClientRect();
            const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
            audioEngine.seek(ratio * duration);
            dispatch({ type: "setElapsed", elapsed: ratio * duration });
          }}
        >
          <div className="h-1 rounded-full bg-white/85" style={{ width: `${progress}%` }} />
        </div>
        <span className="hidden text-xs tabular-nums text-white/45 sm:block">{formatTime(state.elapsed)}</span>
      </div>

      <div className="flex w-[190px] items-center justify-end gap-1">
        <button
          type="button"
          aria-label="打开声音与音效"
          aria-expanded={state.sound.eqOpen}
          onClick={() => dispatch({ type: "toggleEq" })}
          className={`rounded-full p-2 transition hover:bg-white/10 ${
            state.sound.eqOpen || !state.sound.bypass ? "accent-text" : "text-white/55 hover:text-white"
          }`}
        >
          <EqualizerIcon className="h-5 w-5" />
        </button>
        <VolumeControl compact />
        <button
          type="button"
          aria-label="打开播放队列"
          onClick={() => dispatch({ type: "toggleQueue", open: true })}
          className="rounded-full p-2 text-white/55 transition hover:bg-white/10 hover:text-white"
        >
          <QueueIcon className="h-5 w-5" />
        </button>
      </div>
    </footer>
  );
}
