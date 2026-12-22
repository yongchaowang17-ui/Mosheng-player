import { useEffect, useMemo, useRef, useState } from "react";
import { LyricResolver, type ParsedLyrics } from "../../../lib/lyrics";
import { LyricClock } from "../../../lib/lyricClock";
import { usePlayer } from "../../../state/player";

type Props = {
  duration: number;
  large?: boolean;
};

export function LyricsPanel({ large = false }: Props) {
  const { state, currentTrack } = usePlayer();
  const [parsed, setParsed] = useState<ParsedLyrics | null>(null);
  const [loading, setLoading] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const activeLineRef = useRef<HTMLParagraphElement>(null);
  const resolver = useMemo(() => new LyricResolver(), []);
  const clock = useMemo(() => new LyricClock(), []);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    setParsed(null);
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
    return currentTrack.lyrics.map((text) => ({
      time: -1,
      text,
      extended: [],
    }));
  }, [parsed, currentTrack.lyrics]);

  useEffect(() => {
    if (parsed?.lines.length) {
      clock.setLyric(parsed.lines);
      clock.setOffset(parsed.offset);
    } else {
      clock.setLyric([]);
    }
  }, [clock, parsed]);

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
    if (activeIndex >= 0) {
      activeLineRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
    }
  }, [activeIndex]);

  if (!lyricLines.length) {
    return <p className="text-sm text-white/45">在线曲目详情将在这里展示歌词与专辑信息。</p>;
  }

  const start = Math.max(0, activeIndex - 1);
  const visibleLines = lyricLines.length > 8
    ? lyricLines.slice(start, start + 6)
    : lyricLines;

  return (
    <div
      className={`${large ? "max-h-[55vh] space-y-3" : "max-h-[30vh] space-y-3 md:space-y-4"} overflow-y-auto pr-2`}
      aria-busy={loading}
    >
      {loading ? (
        <p className="text-[11px] text-white/35">正在加载在线歌词…</p>
      ) : null}
      {visibleLines.map((line, visibleIndex) => {
        const lineIndex = start + visibleIndex;
        const active = lineIndex === activeIndex;
        return (
          <p
            key={`${line.time}-${line.text}-${lineIndex}`}
            ref={active ? activeLineRef : undefined}
            className={`leading-snug transition-all duration-300 ${
              large
                ? `text-lg leading-8 ${active ? "font-semibold text-white" : "text-white/45"}`
                : active
                  ? "text-[26px] font-bold text-white md:text-[30px]"
                  : lineIndex < activeIndex
                    ? "text-[22px] font-semibold text-white/30 md:text-[25px]"
                    : "text-[22px] font-semibold text-white/20 md:text-[25px]"
            }`}
          >
            {line.text}
            {line.extended.length ? (
              <span className="mt-1 block text-sm font-normal text-white/45">
                {line.extended.join(" / ")}
              </span>
            ) : null}
          </p>
        );
      })}
    </div>
  );
}
