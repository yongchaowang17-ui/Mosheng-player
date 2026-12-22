import { formatTime, parseTime } from "../lib/color";
import { usePlayer } from "../state/player";
import { PlaybackControls } from "./common/PlaybackControls";
import { SectionHeader } from "./common/SectionHeader";
import { Panel } from "./common/Panel";
import { CoverArt } from "../features/player/components/CoverArt";
import { LyricsPanel } from "../features/player/components/LyricsPanel";

export function WorkDetailView() {
  const { state, dispatch, currentTrack } = usePlayer();
  const duration = state.audioDuration || parseTime(currentTrack.duration);
  const progress = duration > 0 ? (state.elapsed / duration) * 100 : 0;

  return (
    <section className="h-full overflow-y-auto px-6 pb-28 pt-20 md:px-12">
      <div className="mx-auto max-w-5xl">
        <button
          type="button"
          onClick={() => dispatch({ type: "setView", view: "flow" })}
          className="mb-6 inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.06] px-3 py-1.5 text-xs text-white/60 transition hover:bg-white/10 hover:text-white"
        >
          <span>‹</span>
          返回正在播放
        </button>

        <div className="flex flex-col gap-8 md:flex-row md:items-start">
          <CoverArt
            sizeClass="aspect-square w-[min(72vw,300px)] sm:w-[340px]"
            showHint={false}
          />

          <div className="min-w-0 flex-1">
            <SectionHeader eyebrow="Work detail" title={currentTrack.title} />
            <p className="mt-2 text-base text-white/55">{currentTrack.artist}</p>
            <p className="mt-1 text-sm text-white/40">{currentTrack.album}</p>

            <div className="mt-5 flex flex-wrap items-center gap-2">
              <span className="source-badge">{currentTrack.source}</span>
              <span className="rounded-full border border-white/10 bg-white/[0.06] px-3 py-1 text-[11px] text-white/50">
                {state.playbackStatus === "playing" ? "播放中" : state.playbackStatus === "error" ? "播放异常" : "已就绪"}
              </span>
            </div>

            <Panel className="mt-7 p-4" label="播放详情">
              <div className="flex items-center justify-between text-xs text-white/45">
                <span>播放详情</span>
                <span className="font-mono tabular-nums">
                  {formatTime(state.elapsed)} / {currentTrack.duration}
                </span>
              </div>
              <div
                className="progress-wrap mt-3 cursor-pointer"
                onClick={(event) => {
                  const rect = event.currentTarget.getBoundingClientRect();
                  const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
                  const nextTime = ratio * duration;
                  dispatch({ type: "setElapsed", elapsed: nextTime });
                }}
              >
                <div className="progress-track">
                  <div className="progress-fill" style={{ width: `${progress}%` }} />
                </div>
              </div>
              <div className="mt-4 border-t border-white/[0.08] pt-4">
                <PlaybackControls size="lg" />
              </div>
            </Panel>
          </div>
        </div>

        <div className="mt-8">
          <SectionHeader eyebrow="Lyrics" title="歌词与作品信息" />
          <Panel className="mt-4 space-y-3 p-5" label="歌词与作品信息">
            <LyricsPanel duration={duration} large />
          </Panel>
        </div>
      </div>
    </section>
  );
}
