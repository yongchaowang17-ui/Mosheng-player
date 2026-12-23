import { useEffect, useMemo, useRef, useState } from "react";
import { audioEngine } from "../../../lib/audioEngine";
import { LyricResolver, type ParsedLyrics } from "../../../lib/lyrics";
import { LyricClock } from "../../../lib/lyricClock";
import { usePlayer } from "../../../state/player";

type Props = {
  duration: number;
  large?: boolean;
};

export function LyricsPanel({ duration, large = false }: Props) {
  const { state, dispatch, currentTrack } = usePlayer();
  const [parsed, setParsed] = useState<ParsedLyrics | null>(null);
  const [loading, setLoading] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const containerRef = useRef<HTMLDivElement>(null);
  const activeLineRef = useRef<HTMLButtonElement>(null);
  const userScrollingUntilRef = useRef(0);
  const resolver = useMemo(() => new LyricResolver(), []);
  const clock = useMemo(() => new LyricClock(), []);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    setParsed(null);
    setActiveIndex(-1);
    setLoading(Boolean(currentTrack.sourceId && currentTrack.musicInfo));
    void resolver
      .resolve(currentTrack, controller.signal)
      .then((result) => {
        if (!cancelled) setParsed(result);
      })
      .catch(() => {
        if (!cancelled) setParsed(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [currentTrack, resolver]);

  const lyricLines = useMemo(() => {
    if (parsed?.lines.length) return parsed.lines;
    const total = currentTrack.lyrics.length;
    const safeDuration = duration > 0 ? duration : total * 20;
    return currentTrack.lyrics.map((text, index) => ({
      time: total > 0 ? Math.round((index / total) * safeDuration * 1000) : -1,
      text,
      extended: [],
    }));
  }, [parsed, currentTrack.lyrics, duration]);

  useEffect(() => {
    if (lyricLines.length) {
      clock.setLyric(lyricLines);
      clock.setOffset(parsed?.offset ?? 0);
    } else {
      clock.setLyric([]);
    }
  }, [clock, lyricLines, parsed?.offset]);

  useEffect(() => {
    const unsubscribe = clock.subscribe(setActiveIndex);
    return () => {
      unsubscribe();
    };
  }, [clock]);

  useEffect(() => {
    clock.setRate(state.sound.pitch || 1);
  }, [clock, state.sound.pitch]);

  useEffect(() => {
    clock.sync(state.elapsed * 1000, state.playbackStatus === "playing");
  }, [clock, parsed, state.elapsed, state.playbackStatus]);

  useEffect(() => {
    if (activeIndex < 0) return;
    if (Date.now() < userScrollingUntilRef.current) return;
    const container = containerRef.current;
    const lineEl = activeLineRef.current;
    if (!container || !lineEl) return;
    // 滚到可视区偏上黄金位置（约 42%），比 scrollIntoView 更平滑且不带动外层滚动
    const targetTop = Math.max(
      0,
      lineEl.offsetTop - container.clientHeight * 0.42 + lineEl.clientHeight * 0.5,
    );
    container.scrollTo({ top: targetTop, behavior: "smooth" });
  }, [activeIndex]);

  function handleUserScroll() {
    userScrollingUntilRef.current = Date.now() + 2600;
  }

  const activeStartElapsedRef = useRef<{ index: number; elapsedMs: number }>({ index: -1, elapsedMs: 0 });
  if (activeStartElapsedRef.current.index !== activeIndex) {
    activeStartElapsedRef.current = {
      index: activeIndex,
      elapsedMs: state.elapsed * 1000 + (parsed?.offset ?? 0),
    };
  }

  function seekToLine(timeMs: number) {
    if (timeMs < 0) return;
    const seconds = timeMs / 1000;
    userScrollingUntilRef.current = 0;
    audioEngine.seek(seconds);
    dispatch({ type: "setElapsed", elapsed: seconds });
    if (!state.isPlaying) {
      dispatch({ type: "togglePlay" });
    }
  }

  if (loading && !lyricLines.length) {
    return <p className="py-8 text-center text-sm text-white/45">正在加载在线歌词…</p>;
  }

  if (!lyricLines.length) {
    return <p className="py-8 text-center text-sm text-white/45">暂无歌词</p>;
  }

  return (
    <div
      ref={containerRef}
      onWheel={handleUserScroll}
      onTouchStart={handleUserScroll}
      className={`lyrics-scroll ${
        large ? "max-h-[56vh] space-y-2.5 py-10" : "h-full space-y-2.5 py-10 md:max-h-[44vh] md:space-y-3 md:py-12"
      } overflow-y-auto px-2`}
      aria-busy={loading}
    >
      {lyricLines.map((line, lineIndex) => {
        const active = lineIndex === activeIndex;
        const seekable = line.time >= 0;
        const distance = activeIndex >= 0 ? Math.abs(lineIndex - activeIndex) : 0;

        let sweepDurationMs = 3000;
        let sweepDelayMs = 0;
        if (active && line.time >= 0) {
          const nextLine = lyricLines[lineIndex + 1];
          const endMs =
            nextLine && nextLine.time > line.time
              ? nextLine.time
              : Math.max(line.time + 3200, duration * 1000);
          const rate = state.sound.pitch || 1;
          sweepDurationMs = Math.max(600, (endMs - line.time) / rate);
          const startMs = activeStartElapsedRef.current.elapsedMs;
          sweepDelayMs = Math.max(0, (startMs - line.time) / rate);
        }

        const inactiveOpacityClass =
          activeIndex < 0
            ? "text-white/55"
            : distance === 1
              ? lineIndex < activeIndex
                ? "text-white/46"
                : "text-white/52"
              : distance === 2
                ? "text-white/30"
                : "text-white/18";

        return (
          <button
            key={`${line.time}-${line.text}-${lineIndex}`}
            ref={active ? activeLineRef : undefined}
            type="button"
            disabled={!seekable}
            onClick={() => seekToLine(line.time)}
            className={`lyric-line block w-full origin-center rounded-xl px-3 py-1.5 text-center leading-snug ${
              seekable ? "cursor-pointer hover:bg-white/[0.06] hover:text-white/85" : "cursor-default"
            } ${
              active ? "lyric-line-active" : "lyric-line-inactive"
            } ${
              large
                ? `text-base leading-7 ${active ? "font-semibold" : inactiveOpacityClass}`
                : active
                  ? "text-[20px] font-bold md:text-[23px]"
                  : `text-[16px] font-medium md:text-[18px] ${inactiveOpacityClass}`
            }`}
          >
            <span
              key={active ? `active-${lineIndex}-${line.time}` : undefined}
              className={active ? "lyric-sweep-text" : undefined}
              style={
                active
                  ? {
                      animationDuration: `${Math.round(sweepDurationMs)}ms`,
                      animationDelay: `-${Math.round(Math.min(sweepDurationMs, sweepDelayMs))}ms`,
                      animationPlayState: state.playbackStatus === "playing" ? "running" : "paused",
                    }
                  : undefined
              }
            >
              {line.text}
            </span>
            {line.extended.length ? (
              <span
                className={`mt-1 block text-sm font-normal transition-opacity duration-500 ${
                  active ? "text-white/75" : "text-white/38"
                }`}
              >
                {line.extended.join(" / ")}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
