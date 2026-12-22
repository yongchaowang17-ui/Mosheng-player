import { usePlayer } from "../state/player";
import { TRACKS } from "../data/tracks";
import { LibraryCollections } from "../features/library/components/LibraryCollections";

export function ListView() {
  const { state, dispatch, visibleTracks, currentTrack } = usePlayer();

  return (
    <section className="h-full overflow-y-auto px-4 pb-44 pt-[calc(var(--safe-top)+64px)] md:px-12 md:pb-28 md:pt-20">
      <div className="mx-auto max-w-5xl">
        <div className="flex flex-col gap-1">
          <span className="text-xs uppercase tracking-[0.18em] text-white/35">Library</span>
          <h2 className="text-2xl font-semibold text-white">搜索与曲库</h2>
        </div>

        <LibraryCollections />

        <div className="mt-6 overflow-hidden rounded-xl border border-white/10 bg-white/[0.045] backdrop-blur-xl">
          {visibleTracks.length === 0 ? (
            <div className="flex min-h-48 flex-col items-center justify-center gap-2 px-6 text-center">
              <span className="text-sm text-white/70">没有找到匹配的曲目</span>
              <span className="text-xs text-white/40">试试搜索歌名、歌手或专辑</span>
            </div>
          ) : (
            visibleTracks.map((track) => {
              const active = track.id === currentTrack.id;
              return (
                <button
                  key={track.id}
                  type="button"
                  onClick={() => dispatch({ type: "selectTrack", index: TRACKS.findIndex((item) => item.id === track.id) })}
                  className="group flex min-h-[58px] w-full items-center justify-between gap-3 border-b border-white/[0.06] px-4 py-2.5 text-left transition last:border-b-0 hover:bg-white/[0.07] focus-visible:bg-white/[0.09] focus-visible:outline-none"
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <span className={`h-2 w-2 shrink-0 rounded-full ${active ? "accent-bg" : "bg-transparent"}`} />
                    <span className="flex min-w-0 flex-col sm:flex-row sm:items-center sm:gap-2">
                      <span className={`truncate text-sm ${active ? "font-medium accent-text" : "text-white/90"}`}>
                        {track.title}
                      </span>
                      <span className="truncate text-xs text-white/45 sm:before:mr-2 sm:before:content-['·']">
                        {track.artist}
                      </span>
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-3">
                    <span className="text-xs tabular-nums text-white/45">{track.duration}</span>
                    <span className="source-badge hidden sm:inline-flex">{track.source}</span>
                  </span>
                </button>
              );
            })
          )}
        </div>
      </div>
    </section>
  );
}
