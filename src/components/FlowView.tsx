import { useMemo, useRef } from "react";
import { colorLabel, formatTime, parseTime } from "../lib/color";
import { audioEngine } from "../lib/audioEngine";
import { usePlayer } from "../state/player";
import {
  EqualizerIcon,
  HeartIcon,
  NextIcon,
  PauseIcon,
  PlayIcon,
  PreviousIcon,
  QueueIcon,
} from "./Icons";
import { VolumeControl } from "./VolumeControl";
import { CoverArt } from "../features/player/components/CoverArt";
import { LyricsPanel } from "../features/player/components/LyricsPanel";

export function FlowView() {
  const { state, dispatch, currentTrack } = usePlayer();
  const wheelLocked = useRef(false);
  const duration = state.audioDuration || parseTime(currentTrack.duration);
  const progress = duration > 0 ? (state.elapsed / duration) * 100 : 0;
  const statusLabel = {
    idle: "就绪",
    loading: "加载中",
    playing: "播放中",
    paused: "已暂停",
    buffering: "缓冲中",
    sourceRefreshing: "刷新音源",
    ended: "已结束",
    error: state.playbackError || "播放失败",
  }[state.playbackStatus];
  const debugEnabled = useMemo(
    () => new URLSearchParams(window.location.search).has("debug"),
    [],
  );

  function handleWheel(event: React.WheelEvent<HTMLElement>) {
    if (wheelLocked.current || Math.abs(event.deltaY) < 25) return;
    const target = event.target as HTMLElement | null;
    if (target) {
      let node: HTMLElement | null = target;
      while (node && node !== event.currentTarget) {
        const style = window.getComputedStyle(node);
        const scrollable =
          (style.overflowY === "auto" || style.overflowY === "scroll") &&
          node.scrollHeight > node.clientHeight + 2;
        if (scrollable) {
          const atTop = node.scrollTop <= 0 && event.deltaY < 0;
          const atBottom = node.scrollTop + node.clientHeight >= node.scrollHeight - 2 && event.deltaY > 0;
          if (!atTop && !atBottom) return;
          break;
        }
        node = node.parentElement;
      }
    }
    wheelLocked.current = true;
    dispatch({ type: event.deltaY > 0 ? "nextTrack" : "prevTrack" });
    window.setTimeout(() => {
      wheelLocked.current = false;
    }, 450);
  }

  function handleProgressClick(event: React.MouseEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    const nextTime = ratio * duration;
    audioEngine.seek(nextTime);
    dispatch({ type: "setElapsed", elapsed: nextTime });
  }

  return (
    <section
      id="view-flow"
      className="relative flex h-full w-full flex-col justify-between overflow-hidden"
      onWheel={handleWheel}
    >
      <div
        className="ambient-layer"
        style={{ backgroundImage: currentTrack.cover }}
        aria-hidden="true"
      />
      <div className="bottom-scrim" aria-hidden="true" />

      <div className="relative z-10 flex items-center justify-between px-6 pt-5 md:px-10">
        {debugEnabled ? (
          <div className="flex items-center gap-2 rounded-full border border-white/10 bg-black/35 px-3.5 py-1.5 text-xs text-white/55 backdrop-blur-md">
            <span className="h-2 w-2 rounded-full accent-bg" />
            <span>原色</span>
            <span className="font-mono text-white/75">
              hsl({currentTrack.rawHsl.h}, {currentTrack.rawHsl.s}%, {currentTrack.rawHsl.l}%)
            </span>
            <span className="opacity-40">→</span>
            <span>钳制后</span>
            <span className="font-mono accent-text">{colorLabel(currentTrack.rawHsl)}</span>
          </div>
        ) : (
          <div className="flex items-center gap-2 text-xs text-white/45">
            <span className="h-1.5 w-1.5 rounded-full accent-bg" />
            <span>墨声 Mosheng</span>
          </div>
        )}
        <div className="hidden text-[11px] text-white/45 sm:block">滚轮上下滑切歌</div>
      </div>

      <div className="relative z-10 flex min-h-0 flex-1 flex-col items-center justify-center gap-6 px-6 pb-4 md:flex-row md:gap-12 md:px-14">
        <div className="flow-cover hidden shrink-0 sm:block">
          <CoverArt sizeClass="aspect-square w-[min(42vw,220px)] md:w-[260px]" />
        </div>

        <div className="flex min-h-0 w-full max-w-lg min-w-0 flex-col overflow-hidden">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <h1 className="truncate text-[30px] font-bold leading-tight tracking-tight text-white md:text-[34px]">
                {currentTrack.title}
              </h1>
              <p className="mt-1.5 truncate text-base text-white/60">
                {currentTrack.artist}
                <span className="mx-2 opacity-40">·</span>
                {currentTrack.album}
              </p>
            </div>
            <button
              type="button"
              aria-label={state.isLiked ? "取消点赞" : "点赞"}
              aria-pressed={state.isLiked}
              onClick={() => {
                dispatch({ type: "toggleLike" });
                dispatch({
                  type: "showToast",
                  message: state.isLiked ? "已取消点赞" : "已点赞，权重已写入本地",
                });
              }}
              className="shrink-0 rounded-full bg-white/10 p-2 text-white/75 transition hover:bg-white/20 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#fa586a]"
            >
              <HeartIcon
                className="h-5 w-5"
                fill={state.isLiked ? "var(--accent-dynamic)" : "none"}
                stroke={state.isLiked ? "var(--accent-dynamic)" : "currentColor"}
              />
            </button>
          </div>

          <div className="mt-6 min-h-0 md:mt-8">
            <LyricsPanel duration={duration} />
          </div>
        </div>
      </div>

      <div className="relative z-10 px-6 pb-7 md:px-12">
        <div className="flex items-center gap-3 md:gap-4">
          <span className="w-9 shrink-0 text-[11px] tabular-nums text-white/55">
            {formatTime(state.elapsed)}
          </span>
          <div
            className="progress-wrap min-w-0 flex-1"
            role="slider"
            aria-label="播放进度"
            aria-valuemin={0}
            aria-valuemax={duration}
            aria-valuenow={Math.round(state.elapsed)}
            tabIndex={0}
            onClick={handleProgressClick}
            onKeyDown={(event) => {
              if (event.key === "ArrowRight") {
                audioEngine.seek(state.elapsed + 5);
                dispatch({ type: "setElapsed", elapsed: state.elapsed + 5 });
              }
              if (event.key === "ArrowLeft") {
                audioEngine.seek(state.elapsed - 5);
                dispatch({ type: "setElapsed", elapsed: state.elapsed - 5 });
              }
            }}
          >
            <div className="progress-track">
              <div className="progress-fill" style={{ width: `${progress}%` }} />
            </div>
          </div>
          <span className="w-9 shrink-0 text-right text-[11px] tabular-nums text-white/55">
            {currentTrack.duration}
          </span>
          <button
            type="button"
            className="source-badge shrink-0"
            onClick={() => dispatch({ type: "showToast", message: "已切换音源备选节点 · 无缝续播" })}
          >
            {currentTrack.source}
          </button>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-center gap-3 sm:flex-nowrap sm:justify-between">
          <div className="hidden w-[140px] truncate text-xs text-white/45 sm:block" title={statusLabel}>
            {statusLabel}
          </div>
          <div className="mx-auto flex items-center gap-6 sm:mx-0 sm:gap-7">
            <button
              type="button"
              aria-label="上一首"
              onClick={() => dispatch({ type: "prevTrack" })}
              className="rounded-full p-1.5 text-white/80 transition hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#fa586a]"
            >
              <PreviousIcon className="h-6 w-6" />
            </button>
            <button
              type="button"
              aria-label={state.isPlaying ? "暂停" : "播放"}
              onClick={() => dispatch({ type: "togglePlay" })}
              className="flex h-11 w-11 items-center justify-center rounded-full bg-white text-[#0b0b0f] shadow-lg transition hover:scale-105 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#fa586a]"
            >
              {state.isPlaying ? <PauseIcon className="h-5 w-5" /> : <PlayIcon className="ml-0.5 h-5 w-5" />}
            </button>
            <button
              type="button"
              aria-label="下一首"
              onClick={() => dispatch({ type: "nextTrack" })}
              className="rounded-full p-1.5 text-white/80 transition hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#fa586a]"
            >
              <NextIcon className="h-6 w-6" />
            </button>
          </div>
          <div className="ml-auto flex min-w-0 items-center justify-end gap-2 sm:ml-0 sm:gap-3">
            <button
              type="button"
              onClick={() => dispatch({ type: "toggleMode" })}
              className="flex items-center gap-1.5 whitespace-nowrap rounded-full border border-white/10 bg-white/10 px-3 py-1.5 text-xs text-white/85 transition hover:bg-white/15 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#fa586a]"
            >
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{ backgroundColor: state.isLocalFallback ? "#fa586a" : "var(--accent-dynamic)" }}
              />
              {state.isLocalFallback ? "本地加权" : "在线推荐"}
            </button>
            <button
              type="button"
              aria-label="打开声音与音效"
              aria-expanded={state.sound.eqOpen}
              onClick={() => dispatch({ type: "toggleEq" })}
              className={`rounded-full p-2 transition hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#fa586a] ${
                state.sound.eqOpen || !state.sound.bypass ? "accent-text" : "text-white/70 hover:text-white"
              }`}
            >
              <EqualizerIcon className="h-5 w-5" />
            </button>
            <VolumeControl />
            <button
              type="button"
              aria-label="打开播放队列"
              onClick={() => dispatch({ type: "toggleQueue", open: true })}
              className="rounded-full p-2 text-white/70 transition hover:bg-white/10 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#fa586a]"
            >
              <QueueIcon className="h-5 w-5" />
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
