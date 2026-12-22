import { useMemo } from "react";
import { TRACKS } from "../data/tracks";
import { usePlayer } from "../state/player";

const categories = [
  { title: "国语流行", query: "国语流行", subtitle: "熟悉的旋律", color: "from-[#3a1622] via-[#26121b] to-[#141118]" },
  { title: "K-Pop", query: "KPOP", subtitle: "节奏与舞台", color: "from-[#2d1738] via-[#1f1328] to-[#131118]" },
  { title: "国际流行", query: "欧美流行", subtitle: "全球热门", color: "from-[#14283e] via-[#121c2c] to-[#11131a]" },
  { title: "粤语经典", query: "粤语经典", subtitle: "港乐记忆", color: "from-[#2b1c3d] via-[#1d152b] to-[#121118]" },
  { title: "摇滚现场", query: "摇滚", subtitle: "吉他与律动", color: "from-[#3a1f16] via-[#261612] to-[#141114]" },
  { title: "电子氛围", query: "电子音乐", subtitle: "合成器脉冲", color: "from-[#122e35] via-[#112026] to-[#111418]" },
  { title: "独立民谣", query: "民谣", subtitle: "木吉他与人声", color: "from-[#172f24] via-[#12211b] to-[#111514]" },
  { title: "深夜纯音", query: "轻音乐 助眠", subtitle: "低亮度沉浸", color: "from-[#232531] via-[#191b24] to-[#121218]" },
];

export function HomeView() {
  const { state, dispatch, currentTrack } = usePlayer();

  const recentTracks = useMemo(() => {
    const byId = new Map(TRACKS.map((track, index) => [track.id, { track, index }]));
    const items: Array<{ track: (typeof TRACKS)[number]; index: number }> = [];
    for (const id of state.playHistory) {
      const found = byId.get(id);
      if (found) items.push(found);
    }
    if (!items.length) {
      TRACKS.slice(0, 8).forEach((track, index) => items.push({ track, index }));
    }
    return items.slice(0, 12);
  }, [state.playHistory]);

  function openCategory(searchText: string) {
    if (state.activePlatform === "local") {
      dispatch({ type: "setActivePlatform", platform: "wy" });
    }
    dispatch({ type: "setQuery", query: searchText });
    dispatch({ type: "setView", view: "library" });
  }

  return (
    <section className="h-full overflow-y-auto px-4 pb-44 pt-[calc(var(--safe-top)+64px)] md:px-10 md:pb-28 md:pt-20">
      <div className="mx-auto max-w-6xl">
        <div className="ink-keep-light relative overflow-hidden rounded-2xl border border-white/[0.09] bg-gradient-to-br from-[#231822] via-[#17171f] to-[#111116] p-4 shadow-[0_24px_60px_rgba(0,0,0,0.22)] sm:p-6 md:p-8">
          <div className="relative z-10 flex flex-row items-center justify-between gap-4 sm:gap-6">
            <div className="min-w-0 max-w-lg flex-1">
              <div className="inline-flex items-center gap-2 text-[11px] font-medium uppercase tracking-[0.16em] text-white/45">
                <span className="h-1.5 w-1.5 rounded-full accent-bg" />
                <span>Listen Now</span>
              </div>
              <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-white md:text-3xl">
                现在就听
              </h1>
              <p className="mt-1 truncate text-xs text-white/60 sm:text-sm">
                {currentTrack.title} · {currentTrack.artist}
              </p>
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (!state.isPlaying) dispatch({ type: "togglePlay" });
                    dispatch({ type: "setView", view: "flow" });
                  }}
                  className="rounded-full bg-[#fa586a] px-4 py-2 text-xs font-semibold text-white shadow-lg shadow-rose-950/40 transition hover:brightness-110"
                >
                  {state.isPlaying ? "正在播放" : "继续聆听"}
                </button>
                <button
                  type="button"
                  onClick={() => dispatch({ type: "setView", view: "library" })}
                  className="rounded-full border border-white/12 bg-white/[0.07] px-3.5 py-2 text-xs font-medium text-white/85 transition hover:bg-white/[0.13] hover:text-white"
                >
                  在线曲库
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={() => dispatch({ type: "setView", view: "flow" })}
              className="group relative h-20 w-20 shrink-0 overflow-hidden rounded-xl border border-white/15 shadow-2xl transition duration-300 hover:scale-[1.03] sm:h-32 sm:w-32 sm:rounded-2xl md:h-36 md:w-36"
              style={{ background: currentTrack.cover }}
              aria-label={`打开 ${currentTrack.title}`}
            >
              {currentTrack.imageUrl ? (
                <img
                  key={currentTrack.imageUrl}
                  src={currentTrack.imageUrl}
                  alt={currentTrack.title}
                  className="h-full w-full object-cover"
                  onError={(event) => {
                    event.currentTarget.style.display = "none";
                  }}
                />
              ) : null}
            </button>
          </div>
          <div className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full bg-[#fa586a]/12 blur-3xl" />
        </div>

        <div className="mt-8 flex items-end justify-between gap-4">
          <div>
            <div className="text-[11px] uppercase tracking-[0.16em] text-white/35">Recently Played</div>
            <h2 className="mt-1 text-xl font-semibold tracking-tight text-white">最近播放</h2>
          </div>
          <button
            type="button"
            onClick={() => dispatch({ type: "setView", view: "flow" })}
            className="text-xs text-white/50 transition hover:text-white"
          >
            查看正在播放
          </button>
        </div>

        <div className="no-scrollbar mt-4 flex gap-3.5 overflow-x-auto pb-1">
          {recentTracks.map(({ track, index }) => {
            const isCurrent = track.id === currentTrack.id;
            return (
              <button
                key={track.id}
                type="button"
                onClick={() => {
                  dispatch({ type: "selectTrack", index, autoPlay: true });
                  dispatch({ type: "setView", view: "flow" });
                }}
                className="group w-[142px] shrink-0 text-left sm:w-[162px]"
              >
                <div
                  className="relative aspect-square w-full overflow-hidden rounded-xl border border-white/10 shadow-lg transition duration-300 group-hover:scale-[1.02] group-hover:border-white/25"
                  style={{ background: track.cover }}
                >
                  {track.imageUrl ? (
                    <img
                      key={track.imageUrl}
                      src={track.imageUrl}
                      alt={track.title}
                      className="h-full w-full object-cover"
                      onError={(event) => {
                        event.currentTarget.style.display = "none";
                      }}
                    />
                  ) : null}
                  {isCurrent ? (
                    <span className="absolute bottom-2 right-2 rounded-full bg-black/60 px-2 py-1 backdrop-blur-md">
                      <span className={`eq-bars ${state.isPlaying ? "" : "paused"}`}>
                        <span />
                        <span />
                        <span />
                      </span>
                    </span>
                  ) : null}
                </div>
                <div className={`mt-2 truncate text-xs font-medium ${isCurrent ? "accent-text" : "text-white/90"}`}>
                  {track.title}
                </div>
                <div className="mt-0.5 truncate text-[11px] text-white/45">{track.artist}</div>
              </button>
            );
          })}
        </div>

        {state.query ? (
          <>
            <div className="mt-8 flex items-end justify-between gap-4">
              <div>
                <div className="text-[11px] uppercase tracking-[0.16em] text-white/35">Recent search</div>
                <h2 className="mt-1 text-xl font-semibold tracking-tight text-white">最近搜索</h2>
              </div>
              <button
                type="button"
                onClick={() => dispatch({ type: "setQuery", query: "" })}
                className="text-xs text-rose-400 transition hover:text-rose-300"
              >
                清除
              </button>
            </div>
            <button
              type="button"
              onClick={() => dispatch({ type: "setView", view: "library" })}
              className="mt-4 flex w-full items-center gap-4 rounded-xl border border-white/10 bg-white/[0.045] p-4 text-left backdrop-blur-xl transition hover:bg-white/[0.08]"
            >
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/10 text-base text-white/80">
                {state.query.slice(0, 1).toUpperCase()}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm text-white">{state.query}</span>
                <span className="mt-0.5 block text-xs text-white/45">搜索词 · 在线曲库</span>
              </span>
              <span className="text-white/40">›</span>
            </button>
          </>
        ) : null}

        <div className="mt-8 flex items-end justify-between gap-4">
          <div>
            <div className="text-[11px] uppercase tracking-[0.16em] text-white/35">Browse</div>
            <h2 className="mt-1 text-xl font-semibold tracking-tight text-white">类别浏览</h2>
          </div>
          <span className="text-xs text-white/35">点击直接探索</span>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
          {categories.map((category) => (
            <button
              key={category.title}
              type="button"
              onClick={() => openCategory(category.query)}
              className={`ink-keep-light group relative aspect-[1.45] overflow-hidden rounded-xl border border-white/[0.08] bg-gradient-to-br ${category.color} p-4 text-left shadow-lg transition hover:-translate-y-0.5 hover:border-white/20 hover:shadow-xl`}
            >
              <span className="absolute -right-8 -top-8 h-24 w-24 rounded-full bg-white/[0.07] blur-2xl transition group-hover:scale-125" />
              <span className="relative z-10 flex h-full flex-col justify-end">
                <span className="text-sm font-semibold text-white">{category.title}</span>
                <span className="mt-1 text-[11px] text-white/50">{category.subtitle}</span>
              </span>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
