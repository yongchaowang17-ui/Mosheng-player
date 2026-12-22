import { useMemo, useRef, useState } from "react";
import { colorLabel, formatTime, parseTime } from "../lib/color";
import { audioEngine } from "../lib/audioEngine";
import { downloadTrack } from "../lib/downloader";
import { usePlayer } from "../state/player";
import {
  ChevronDownIcon,
  DownloadIcon,
  EqualizerIcon,
  HeartIcon,
  NextIcon,
  PauseIcon,
  PlayIcon,
  PreviousIcon,
  QueueIcon,
  RepeatIcon,
  RepeatOneIcon,
  ShuffleIcon,
} from "./Icons";
import { VolumeControl } from "./VolumeControl";
import { CoverArt } from "../features/player/components/CoverArt";
import { LyricsPanel } from "../features/player/components/LyricsPanel";
import type { PlayMode } from "../types";

const PLAY_MODE_LABEL: Record<PlayMode, string> = {
  "repeat-all": "列表循环",
  "repeat-one": "单曲循环",
  shuffle: "随机播放",
  order: "顺序播放",
};

export function FlowView() {
  const { state, dispatch, currentTrack } = usePlayer();
  const wheelLocked = useRef(false);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const progressRef = useRef<HTMLDivElement>(null);
  const [scrubTime, setScrubTime] = useState<number | null>(null);
  const [downloading, setDownloading] = useState(false);

  async function handleDownloadCurrent() {
    if (downloading) return;
    setDownloading(true);
    dispatch({ type: "showToast", message: `正在下载：${currentTrack.title}…` });
    try {
      const result = await downloadTrack(currentTrack, state.sources);
      dispatch({ type: "showToast", message: result });
    } catch (caught) {
      dispatch({
        type: "showToast",
        message: caught instanceof Error ? caught.message : "下载失败，请检查音源脚本",
      });
    } finally {
      setDownloading(false);
    }
  }
  const duration = state.audioDuration || parseTime(currentTrack.duration);
  const displayTime = scrubTime ?? state.elapsed;
  const progress = duration > 0 ? Math.min(100, Math.max(0, (displayTime / duration) * 100)) : 0;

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
          return;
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

  function calcTimeFromClientX(clientX: number): number {
    const rect = progressRef.current?.getBoundingClientRect();
    if (!rect || !rect.width || duration <= 0) return 0;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return ratio * duration;
  }

  function handlePointerDown(event: React.PointerEvent<HTMLDivElement>) {
    if (duration <= 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    setScrubTime(calcTimeFromClientX(event.clientX));
  }

  function handlePointerMove(event: React.PointerEvent<HTMLDivElement>) {
    if (scrubTime === null) return;
    setScrubTime(calcTimeFromClientX(event.clientX));
  }

  function handlePointerUp(event: React.PointerEvent<HTMLDivElement>) {
    if (scrubTime === null) return;
    const nextTime = calcTimeFromClientX(event.clientX);
    setScrubTime(null);
    audioEngine.seek(nextTime);
    dispatch({ type: "setElapsed", elapsed: nextTime });
  }

  function renderPlayModeIcon() {
    if (state.playMode === "repeat-one") return <RepeatOneIcon className="h-4 w-4" />;
    if (state.playMode === "shuffle") return <ShuffleIcon className="h-4 w-4" />;
    return <RepeatIcon className="h-4 w-4" />;
  }

  const ambientStyle = currentTrack.imageUrl
    ? { backgroundImage: `url("${currentTrack.imageUrl}"), ${currentTrack.cover}` }
    : { backgroundImage: currentTrack.cover };

  return (
    <section
      id="view-flow"
      className="relative flex h-full w-full flex-col justify-between overflow-hidden"
      onWheel={handleWheel}
      onTouchStart={(event) => {
        const touch = event.touches[0];
        if (!touch) return;
        const target = event.target as HTMLElement | null;
        if (target?.closest(".progress-wrap, .lyrics-scroll, input")) {
          touchStartRef.current = null;
          return;
        }
        touchStartRef.current = { x: touch.clientX, y: touch.clientY };
      }}
      onTouchEnd={(event) => {
        const start = touchStartRef.current;
        touchStartRef.current = null;
        const touch = event.changedTouches[0];
        if (!start || !touch) return;
        const dx = touch.clientX - start.x;
        const dy = touch.clientY - start.y;
        if (Math.abs(dx) > 64 && Math.abs(dx) > Math.abs(dy) * 1.3) {
          dispatch({ type: dx < 0 ? "nextTrack" : "prevTrack" });
        } else if (dy > 96 && dy > Math.abs(dx) * 1.5) {
          dispatch({ type: "setView", view: state.previousView || "home" });
        }
      }}
    >
      <div className="ambient-layer" style={ambientStyle} aria-hidden="true" />
      <div className="bottom-scrim" aria-hidden="true" />

      <div
        data-tauri-drag-region
        className="relative z-10 flex items-center justify-between px-5 pt-[calc(env(safe-area-inset-top,0px)+14px)] md:px-10 md:pt-7"
      >
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            aria-label="收起正在播放"
            onClick={() => dispatch({ type: "setView", view: state.previousView || "home" })}
            className="flex items-center gap-1 rounded-full border border-white/10 bg-black/25 px-2.5 py-1.5 text-xs text-white/75 backdrop-blur-md transition hover:bg-white/15 hover:text-white"
          >
            <ChevronDownIcon className="h-4 w-4" />
            <span className="hidden sm:inline">返回</span>
          </button>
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
          ) : null}
        </div>
        <div className="hidden text-[11px] text-white/45 sm:block">点击歌词跳转 · 拖动进度条定位</div>
      </div>

      <div className="relative z-10 flex min-h-0 flex-1 flex-col items-center justify-center gap-5 px-6 pb-3 md:flex-row md:gap-12 md:px-14">
        <div className="flow-cover shrink-0">
          <CoverArt
            sizeClass="aspect-square w-[min(48vw,190px)] sm:w-[220px] md:w-[280px]"
            showHint={false}
          />
        </div>

        <div className="flex min-h-0 w-full max-w-lg min-w-0 flex-col overflow-hidden">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <h1 className="truncate text-[24px] font-bold leading-tight tracking-tight text-white sm:text-[30px] md:text-[34px]">
                {currentTrack.title}
              </h1>
              <p className="mt-1 truncate text-sm text-white/60 sm:text-base">
                {currentTrack.artist}
                {currentTrack.album ? (
                  <>
                    <span className="mx-2 opacity-40">·</span>
                    {currentTrack.album}
                  </>
                ) : null}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                disabled={downloading}
                title="下载当前歌曲"
                aria-label="下载当前歌曲"
                onClick={() => void handleDownloadCurrent()}
                className={`rounded-full bg-white/10 p-2 text-white/75 transition hover:bg-white/20 hover:text-white disabled:opacity-50 ${
                  downloading ? "animate-pulse accent-text" : ""
                }`}
              >
                <DownloadIcon className="h-5 w-5" />
              </button>
              <button
                type="button"
                aria-label={state.isLiked ? "取消喜欢" : "喜欢"}
                aria-pressed={state.isLiked}
                onClick={() => {
                  dispatch({ type: "toggleLike" });
                  dispatch({
                    type: "showToast",
                    message: state.isLiked ? "已取消喜欢" : "已加入我喜欢的音乐",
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
          </div>

          <div className="mt-4 min-h-0 md:mt-6">
            <LyricsPanel duration={duration} />
          </div>
        </div>
      </div>

      <div className="relative z-10 px-5 pb-[calc(env(safe-area-inset-bottom,0px)+20px)] md:px-12 md:pb-7">
        <div className="flex items-center gap-3 md:gap-4">
          <span className="w-10 shrink-0 text-[11px] tabular-nums text-white/60">
            {formatTime(displayTime)}
          </span>
          <div
            ref={progressRef}
            className={`progress-wrap min-w-0 flex-1 ${scrubTime !== null ? "scrubbing" : ""}`}
            role="slider"
            aria-label="播放进度"
            aria-valuemin={0}
            aria-valuemax={duration}
            aria-valuenow={Math.round(displayTime)}
            tabIndex={0}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={() => setScrubTime(null)}
            onKeyDown={(event) => {
              if (event.key === "ArrowRight") {
                const next = Math.min(duration, state.elapsed + 5);
                audioEngine.seek(next);
                dispatch({ type: "setElapsed", elapsed: next });
              }
              if (event.key === "ArrowLeft") {
                const next = Math.max(0, state.elapsed - 5);
                audioEngine.seek(next);
                dispatch({ type: "setElapsed", elapsed: next });
              }
            }}
          >
            <div className="progress-track">
              <div className="progress-fill" style={{ width: `${progress}%` }} />
            </div>
          </div>
          <span className="w-10 shrink-0 text-right text-[11px] tabular-nums text-white/60">
            {formatTime(duration)}
          </span>
          <button
            type="button"
            title="点击重新解析音源"
            className="source-badge hidden shrink-0 sm:inline-flex"
            onClick={() => {
              dispatch({ type: "retryTrack", refreshSource: true });
              dispatch({ type: "showToast", message: "正在重新解析音源…" });
            }}
          >
            {currentTrack.source}
          </button>
        </div>

        <div className="mt-3 flex items-center justify-between gap-2">
          <div className="hidden w-[160px] truncate text-xs text-white/45 md:block" title={statusLabel}>
            {statusLabel}
          </div>
          <div className="mx-auto flex items-center gap-5 md:mx-0 md:gap-6">
            <button
              type="button"
              title={`播放模式：${PLAY_MODE_LABEL[state.playMode]}`}
              aria-label={`切换播放模式，当前${PLAY_MODE_LABEL[state.playMode]}`}
              onClick={() => {
                dispatch({ type: "cyclePlayMode" });
              }}
              className={`rounded-full p-2 transition hover:bg-white/10 ${
                state.playMode === "order" ? "text-white/45 hover:text-white" : "accent-text"
              }`}
            >
              {renderPlayModeIcon()}
            </button>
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
              className="flex h-12 w-12 items-center justify-center rounded-full bg-white text-[#0b0b0f] shadow-lg transition hover:scale-105 active:scale-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#fa586a]"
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
            <button
              type="button"
              aria-label="打开声音与音效"
              aria-expanded={state.sound.eqOpen}
              onClick={() => dispatch({ type: "toggleEq" })}
              className={`rounded-full p-2.5 transition hover:bg-white/10 md:hidden ${
                state.sound.eqOpen || !state.sound.bypass ? "accent-text" : "text-white/70 hover:text-white"
              }`}
            >
              <EqualizerIcon className="h-5 w-5" />
            </button>
            <button
              type="button"
              aria-label="打开播放队列"
              onClick={() => dispatch({ type: "toggleQueue", open: true })}
              className="rounded-full p-2.5 text-white/70 transition hover:bg-white/10 hover:text-white md:hidden"
            >
              <QueueIcon className="h-5 w-5" />
            </button>
          </div>
          <div className="hidden items-center justify-end gap-2 md:flex">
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
