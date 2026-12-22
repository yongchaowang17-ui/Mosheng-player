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
    clock.sync(state.elapsed * 1000, state.playbackStatus === "playing");
  }, [clock, parsed, state.elapsed, state.playbackStatus]);

  useEffect(() => {
    if (activeIndex < 0) return;
    if (Date.now() < userScrollingUntilRef.current) return;
    activeLineRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [activeIndex]);

  function handleUserScroll() {
    userScrollingUntilRef.current = Date.now() + 2600;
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
    return <p className="text-sm text-white/45">正在加载在线歌词…</p>;
  }

  if (!lyricLines.length) {
    return <p className="text-sm text-white/45">暂无歌词</p>;
  }

  return (
    <div
      ref={containerRef}
      onWheel={handleUserScroll}
      onTouchStart={handleUserScroll}
      className={`lyrics-scroll ${
        large ? "max-h-[56vh] space-y-2.5" : "max-h-[38vh] space-y-2.5 md:max-h-[44vh] md:space-y-3"
      } overflow-y-auto py-8 pr-2`}
      aria-busy={loading}
    >
      {lyricLines.map((line, lineIndex) => {
        const active = lineIndex === activeIndex;
        const seekable = line.time >= 0;
        const distance = activeIndex >= 0 ? Math.abs(lineIndex - activeIndex) : 0;

        // 计算当前歌词行的渐变推进百分比（0-100%）
        let activeSweep = 100;
        if (active && line.time >= 0) {
          const currentMs = state.elapsed * 1000 - (parsed?.offset ?? 0);
          const nextLine = lyricLines[lineIndex + 1];
          const endMs =
            nextLine && nextLine.time > line.time
              ? nextLine.time
              : Math.max(line.time + 3200, duration * 1000);
          const span = Math.max(800, endMs - line.time);
          activeSweep = Math.max(0, Math.min(100, ((currentMs - line.time) / span) * 100));
        }

        const inactiveOpacityClass =
          activeIndex < 0
            ? "text-white/55"
            : distance === 1
              ? lineIndex < activeIndex
                ? "text-white/45"
                : "text-white/40"
              : distance === 2
                ? "text-white/28 blur-[0.35px]"
                : "text-white/18 blur-[0.7px]";

        return (
          <button
            key={`${line.time}-${line.text}-${lineIndex}`}
            ref={active ? activeLineRef : undefined}
            type="button"
            disabled={!seekable}
            onClick={() => seekToLine(line.time)}
            className={`block w-full origin-left rounded-xl px-2 py-1 text-left leading-snug transition-all duration-300 ${
              seekable ? "cursor-pointer hover:bg-white/[0.06] hover:text-white/85" : "cursor-default"
            } ${
              large
                ? `text-base leading-7 ${active ? "scale-[1.02] font-semibold" : inactiveOpacityClass}`
                : active
                  ? "scale-[1.02] text-[20px] font-bold md:text-[23px]"
                  : `text-[16.5px] font-medium md:text-[18.5px] ${inactiveOpacityClass}`
            }`}
          >
            <span
              style={
                active
                  ? {
                      backgroundImage: `linear-gradient(90deg, #ffffff 0%, #ffffff ${activeSweep.toFixed(1)}%, rgba(255, 255, 255, 0.34) ${Math.min(100, activeSweep + 14).toFixed(1)}%, rgba(255, 255, 255, 0.34) 100%)`,
                      WebkitBackgroundClip: "text",
                      backgroundClip: "text",
                      color: "transparent",
                      filter:
                        "drop-shadow(0 0 14px color-mix(in srgb, var(--accent-dynamic) 42%, transparent))",
                    }
                  : undefined
              }
            >
              {line.text}
            </span>
            {line.extended.length ? (
              <span
                className={`mt-1 block text-sm font-normal transition-opacity duration-300 ${
                  active ? "text-white/75" : "text-white/40"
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
