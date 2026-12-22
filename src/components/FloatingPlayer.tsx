import { useRef, useState } from "react";
import { formatTime, parseTime } from "../lib/color";
import { audioEngine } from "../lib/audioEngine";
import { usePlayer } from "../state/player";
import { EqualizerIcon, NextIcon, PauseIcon, PlayIcon, PreviousIcon, QueueIcon } from "./Icons";
import { VolumeControl } from "./VolumeControl";

export function FloatingPlayer({ visible }: { visible: boolean }) {
  const { state, dispatch, currentTrack } = usePlayer();
  const progressRef = useRef<HTMLDivElement>(null);
  const [scrubTime, setScrubTime] = useState<number | null>(null);
  const duration = state.audioDuration || parseTime(currentTrack.duration);
  const displayTime = scrubTime ?? state.elapsed;
  const progress = duration > 0 ? Math.min(100, Math.max(0, (displayTime / duration) * 100)) : 0;

  function calcTimeFromClientX(clientX: number): number {
    const rect = progressRef.current?.getBoundingClientRect();
    if (!rect || !rect.width || duration <= 0) return 0;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return ratio * duration;
  }

  return (
    <footer
      className={`floating-bar ${visible ? "visible" : ""}`}
      aria-hidden={!visible}
      onClick={(event) => {
        const target = event.target as HTMLElement;
        if (target.closest("button, input, [role='button'], [role='slider']")) return;
        dispatch({ type: "setView", view: "flow" });
      }}
    >
      <div className="flex min-w-0 flex-1 items-center gap-3 md:flex-none md:w-[230px]">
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
          className="h-9 w-9 shrink-0 cursor-pointer overflow-hidden rounded-full border border-white/15 shadow-sm transition hover:border-white/30 md:h-11 md:w-11 md:rounded-lg"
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
        <div className="min-w-0 flex-1 cursor-pointer pr-2">
          <div className="truncate text-sm font-medium text-white">{currentTrack.title}</div>
          <div className="truncate text-xs text-white/50">{currentTrack.artist}</div>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1 sm:gap-2.5 md:min-w-0 md:max-w-lg md:flex-1 md:gap-3 md:px-4">
        <button
          type="button"
          aria-label="上一首"
          onClick={() => dispatch({ type: "prevTrack" })}
          className="flex h-7 w-7 items-center justify-center rounded-full text-white/65 transition hover:bg-white/10 hover:text-white active:scale-95 sm:h-8 sm:w-8"
        >
          <PreviousIcon className="h-4 w-4" />
        </button>
        <button
          type="button"
          aria-label={state.isPlaying ? "暂停" : "播放"}
          onClick={() => dispatch({ type: "togglePlay" })}
          className="flex h-8 w-8 items-center justify-center rounded-full border border-white/15 bg-white/15 text-white transition hover:scale-105 active:scale-95 md:border-transparent md:bg-white md:text-[#0b0b0f]"
        >
          {state.isPlaying ? <PauseIcon className="h-3.5 w-3.5" /> : <PlayIcon className="ml-0.5 h-3.5 w-3.5" />}
        </button>
        <button
          type="button"
          aria-label="下一首"
          onClick={() => dispatch({ type: "nextTrack" })}
          className="flex h-7 w-7 items-center justify-center rounded-full text-white/65 transition hover:bg-white/10 hover:text-white active:scale-95 sm:h-8 sm:w-8"
        >
          <NextIcon className="h-4 w-4" />
        </button>
        <div
          ref={progressRef}
          role="slider"
          aria-label="播放进度"
          aria-valuemin={0}
          aria-valuemax={duration}
          aria-valuenow={Math.round(displayTime)}
          tabIndex={0}
          className="progress-wrap ml-2 hidden min-w-0 flex-1 sm:flex"
          onPointerDown={(event) => {
            if (duration <= 0) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            setScrubTime(calcTimeFromClientX(event.clientX));
          }}
          onPointerMove={(event) => {
            if (scrubTime === null) return;
            setScrubTime(calcTimeFromClientX(event.clientX));
          }}
          onPointerUp={(event) => {
            if (scrubTime === null) return;
            const next = calcTimeFromClientX(event.clientX);
            setScrubTime(null);
            audioEngine.seek(next);
            dispatch({ type: "setElapsed", elapsed: next });
          }}
          onPointerCancel={() => setScrubTime(null)}
        >
          <div className="progress-track">
            <div className="progress-fill" style={{ width: `${progress}%` }} />
          </div>
        </div>
        <span className="hidden text-xs tabular-nums text-white/45 sm:block">{formatTime(displayTime)}</span>
      </div>

      <div className="hidden items-center justify-end gap-1 md:flex md:w-[230px]">
        <button
          type="button"
          aria-label="打开声音与音效"
          aria-expanded={state.sound.eqOpen}
          onClick={() => dispatch({ type: "toggleEq" })}
          className={`rounded-full p-2 transition hover:bg-white/10 ${
            state.sound.eqOpen || !state.sound.bypass ? "accent-text" : "text-white/55 hover:text-white"
          }`}
        >
          <EqualizerIcon className="h-4 w-4" />
        </button>
        <VolumeControl compact />
        <button
          type="button"
          aria-label="打开播放队列"
          onClick={() => dispatch({ type: "toggleQueue", open: true })}
          className="rounded-full p-2 text-white/55 transition hover:bg-white/10 hover:text-white"
        >
          <QueueIcon className="h-4 w-4" />
        </button>
      </div>
    </footer>
  );
}
