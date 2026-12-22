import { SectionHeader } from "../../../components/common/SectionHeader";
import { usePlayer } from "../../../state/player";
import { useOnlineLibrary } from "../hooks/useOnlineLibrary";
import { PlatformTabs } from "./PlatformTabs";
import { TrackTable } from "./TrackTable";

type Props = {
  eyebrow: string;
  title: string;
  description: string;
};

export function LibraryPage({ eyebrow, title, description }: Props) {
  const { dispatch } = usePlayer();
  const {
    platform,
    setPlatform,
    query,
    loading,
    error,
    visibleRows,
    playRow,
    openDetail,
    playAll,
    shuffle,
  } = useOnlineLibrary();

  return (
    <section className="h-full overflow-y-auto px-6 pb-28 pt-20 md:px-12">
      <div className="mx-auto max-w-5xl">
        <SectionHeader eyebrow={eyebrow} title={title} description={description} />
        <PlatformTabs value={platform} onChange={setPlatform} />

        <div className="mt-5 flex items-center justify-between gap-3 rounded-lg border border-white/10 bg-white/[0.045] px-4 py-3">
          <span className="min-w-0 truncate text-xs text-white/50">
            {query
              ? `搜索：${query}`
              : platform === "local"
                ? "本地曲库"
                : "在顶部搜索框输入歌名、歌手或专辑"}
          </span>
          <span className="shrink-0 font-mono text-[10px] text-white/35">
            {loading ? "LOADING" : error ? "ERROR" : `${visibleRows.length} ITEMS`}
          </span>
        </div>

        <div className="mt-4 flex items-center justify-between gap-3">
          <div className="flex gap-2">
            <button
              type="button"
              disabled={!visibleRows.length}
              onClick={playAll}
              className="rounded-full bg-white px-3.5 py-2 text-xs font-semibold text-[#0b0b0f] transition hover:bg-white/90 disabled:cursor-not-allowed disabled:opacity-40"
            >
              ▶ 播放全部
            </button>
            <button
              type="button"
              disabled={!visibleRows.length}
              onClick={shuffle}
              className="rounded-full border border-white/10 bg-white/[0.06] px-3.5 py-2 text-xs text-white/70 transition hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
            >
              ↗ 随机播放
            </button>
          </div>
          <span className="font-mono text-[10px] text-white/30">MODULAR LIBRARY</span>
        </div>

        <TrackTable
          rows={visibleRows}
          loading={loading}
          error={error}
          onPlay={playRow}
          onOpenDetail={openDetail}
          onOpenArtist={(artist) => {
            dispatch({ type: "setArtist", artist });
            dispatch({ type: "setQuery", query: artist });
            dispatch({ type: "setView", view: "artist" });
          }}
        />
      </div>
    </section>
  );
}
