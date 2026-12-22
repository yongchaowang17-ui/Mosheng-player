import { usePlayer } from "../state/player";

const categories = [
  { title: "国语流行", subtitle: "熟悉的旋律", color: "from-rose-500/90 to-rose-900/80" },
  { title: "K-Pop", subtitle: "节奏与舞台", color: "from-fuchsia-500/90 to-indigo-900/80" },
  { title: "国际流行", subtitle: "全球热门", color: "from-sky-500/90 to-blue-900/80" },
  { title: "粤语流行", subtitle: "港乐经典", color: "from-violet-500/90 to-purple-900/80" },
  { title: "摇滚", subtitle: "吉他与现场", color: "from-orange-500/90 to-red-950/80" },
  { title: "电子", subtitle: "合成器脉冲", color: "from-cyan-500/90 to-teal-950/80" },
  { title: "民谣", subtitle: "木吉他与人声", color: "from-lime-500/90 to-emerald-950/80" },
  { title: "深夜模式", subtitle: "低亮度听感", color: "from-slate-500/90 to-slate-950/80" },
];

export function HomeView() {
  const { state, dispatch, currentTrack } = usePlayer();

  return (
    <section className="h-full overflow-y-auto px-6 pb-28 pt-20 md:px-10">
      <div className="mx-auto max-w-6xl">
        <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-gradient-to-r from-blue-600 via-indigo-500 to-violet-600 p-6 shadow-[0_24px_60px_rgba(0,0,0,0.28)] md:p-8">
          <div className="relative z-10 max-w-xl">
            <div className="text-xs font-medium uppercase tracking-[0.18em] text-white/65">Mosheng Radio</div>
            <h1 className="mt-2 text-2xl font-semibold text-white md:text-3xl">今天听点什么？</h1>
            <p className="mt-2 max-w-md text-sm leading-6 text-white/75">
              从本地曲库到在线音源，按你的听感继续探索。
            </p>
            <button
              type="button"
              onClick={() => dispatch({ type: "setView", view: "library" })}
              className="mt-5 rounded-full bg-white px-4 py-2 text-xs font-semibold text-blue-700 shadow-lg transition hover:bg-white/90"
            >
              浏览在线曲库
            </button>
          </div>
          <div className="absolute -right-12 -top-16 h-64 w-64 rounded-full border border-white/20 bg-white/10 blur-2xl" />
          <div className="absolute -bottom-24 right-24 h-56 w-56 rounded-full border border-white/10 bg-white/10 blur-2xl" />
        </div>

        <div className="mt-8 flex items-end justify-between gap-4">
          <div>
            <div className="text-xs uppercase tracking-[0.16em] text-white/35">Continue</div>
            <h2 className="mt-1 text-xl font-semibold text-white">最近播放</h2>
          </div>
          <button
            type="button"
            onClick={() => dispatch({ type: "setView", view: "flow" })}
            className="text-xs text-white/50 transition hover:text-white"
          >
            查看正在播放
          </button>
        </div>

        <button
          type="button"
          onClick={() => dispatch({ type: "setView", view: "flow" })}
          className="mt-4 flex w-full items-center gap-4 rounded-xl border border-white/10 bg-white/[0.055] p-4 text-left backdrop-blur-xl transition hover:bg-white/[0.09]"
        >
          <span
            role="button"
            tabIndex={0}
            aria-label="打开正在播放"
            onClick={(event) => {
              event.stopPropagation();
              dispatch({ type: "setView", view: "flow" });
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                event.stopPropagation();
                dispatch({ type: "setView", view: "flow" });
              }
            }}
            className="h-16 w-16 shrink-0 cursor-pointer rounded-lg border border-white/10 shadow-lg transition hover:scale-105"
            style={{ background: currentTrack.cover }}
          >
            {currentTrack.imageUrl ? (
              <img
                src={currentTrack.imageUrl}
                alt=""
                className="h-full w-full rounded-lg object-cover"
                onError={(event) => {
                  event.currentTarget.style.display = "none";
                }}
              />
            ) : null}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium text-white">{currentTrack.title}</span>
            <span className="mt-1 block truncate text-xs text-white/45">{currentTrack.artist} · {currentTrack.album}</span>
          </span>
          <span className="hidden shrink-0 rounded-full border border-white/10 bg-white/10 px-3 py-1.5 text-xs text-white/70 sm:block">
            继续播放
          </span>
        </button>

        {state.query ? (
          <>
            <div className="mt-8 flex items-end justify-between gap-4">
              <div>
                <div className="text-xs uppercase tracking-[0.16em] text-white/35">Recent search</div>
                <h2 className="mt-1 text-xl font-semibold text-white">最近搜索</h2>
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
              className="mt-4 flex w-full items-center gap-4 rounded-xl border border-white/10 bg-white/[0.055] p-4 text-left backdrop-blur-xl transition hover:bg-white/[0.09]"
            >
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-white/10 text-lg text-white/80">
                {state.query.slice(0, 1).toUpperCase()}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm text-white">{state.query}</span>
                <span className="mt-1 block text-xs text-white/45">搜索词 · 在线曲库</span>
              </span>
              <span className="text-white/40">›</span>
            </button>
          </>
        ) : null}

        <div className="mt-8 flex items-end justify-between gap-4">
          <div>
            <div className="text-xs uppercase tracking-[0.16em] text-white/35">Browse</div>
            <h2 className="mt-1 text-xl font-semibold text-white">类别浏览</h2>
          </div>
          <span className="text-xs text-white/35">按听感探索</span>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
          {categories.map((category) => (
            <button
              key={category.title}
              type="button"
              onClick={() => dispatch({ type: "setView", view: "library" })}
              className={`group relative aspect-[1.35] overflow-hidden rounded-xl border border-white/10 bg-gradient-to-br ${category.color} p-4 text-left shadow-lg transition hover:-translate-y-0.5 hover:shadow-xl`}
            >
              <span className="absolute -right-8 -top-8 h-28 w-28 rounded-full bg-white/15 blur-xl transition group-hover:scale-110" />
              <span className="relative z-10 flex h-full flex-col justify-end">
                <span className="text-sm font-semibold text-white">{category.title}</span>
                <span className="mt-1 text-[11px] text-white/65">{category.subtitle}</span>
              </span>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
