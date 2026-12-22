import { usePlayer } from "../state/player";
import { TRACKS } from "../data/tracks";
import { RepeatIcon, RepeatOneIcon, ShuffleIcon } from "./Icons";
import type { PlayMode } from "../types";

const MODE_LABELS: Record<PlayMode, string> = {
  "repeat-all": "列表循环",
  "repeat-one": "单曲循环",
  shuffle: "随机播放",
  order: "顺序播放",
};

export function QueueDrawer() {
  const { state, dispatch } = usePlayer();

  function renderModeIcon() {
    if (state.playMode === "repeat-one") return <RepeatOneIcon className="h-3.5 w-3.5" />;
    if (state.playMode === "shuffle") return <ShuffleIcon className="h-3.5 w-3.5" />;
    return <RepeatIcon className="h-3.5 w-3.5" />;
  }

  return (
    <>
      <div
        className={`fixed inset-0 z-40 bg-black/35 transition-opacity ${
          state.queueOpen ? "pointer-events-auto opacity-100" : "pointer-events-none opacity-0"
        }`}
        onClick={() => dispatch({ type: "toggleQueue", open: false })}
        aria-hidden="true"
      />
      <aside
        className={`queue-drawer ${state.queueOpen ? "open" : ""}`}
        aria-hidden={!state.queueOpen}
        aria-label="播放队列"
        style={{ visibility: state.queueOpen ? "visible" : "hidden" }}
      >
        <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-4">
          <div>
            <h3 className="text-sm font-medium text-white">待播清单</h3>
            <p className="mt-0.5 text-[11px] text-white/40">{TRACKS.length} 首曲目</p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => dispatch({ type: "cyclePlayMode" })}
              className={`inline-flex items-center gap-1 rounded-full border border-white/10 px-2.5 py-1 text-[11px] transition hover:bg-white/10 ${
                state.playMode === "order" ? "text-white/55" : "accent-text"
              }`}
            >
              {renderModeIcon()}
              <span>{MODE_LABELS[state.playMode]}</span>
            </button>
            <button
              type="button"
              onClick={() => dispatch({ type: "toggleQueue", open: false })}
              className="rounded-full px-2 py-1 text-xs text-white/55 transition hover:bg-white/10 hover:text-white"
            >
              完成
            </button>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto p-3">
          {TRACKS.map((track, index) => {
            const active = index === state.currentIndex;
            return (
              <button
                key={track.id}
                type="button"
                onClick={() => {
                  dispatch({ type: "selectTrack", index, autoPlay: true });
                  dispatch({ type: "toggleQueue", open: false });
                }}
                className={`flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-left transition hover:bg-white/[0.08] ${
                  active ? "bg-white/[0.08]" : ""
                }`}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  {active ? (
                    <span className={`eq-bars shrink-0 ${state.isPlaying ? "" : "paused"}`}>
                      <span />
                      <span />
                      <span />
                    </span>
                  ) : null}
                  <span className="min-w-0">
                    <span className={`block truncate text-sm ${active ? "font-medium accent-text" : "text-white/90"}`}>
                      {track.title}
                    </span>
                    <span className="mt-0.5 block truncate text-xs text-white/45">{track.artist}</span>
                  </span>
                </span>
                <span className="shrink-0 text-[11px] tabular-nums text-white/40">{track.duration}</span>
              </button>
            );
          })}
        </div>
      </aside>
    </>
  );
}
