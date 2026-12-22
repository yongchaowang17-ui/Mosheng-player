import { useEffect } from "react";
import { SectionHeader } from "../../../components/common/SectionHeader";
import { Panel } from "../../../components/common/Panel";
import { usePlayer } from "../../../state/player";
import { useOnlineLibrary } from "../hooks/useOnlineLibrary";
import { PlatformTabs } from "./PlatformTabs";
import { TrackTable } from "./TrackTable";

export function ArtistView() {
  const { state, dispatch } = usePlayer();
  const artist = state.selectedArtist ?? state.query.trim();
  const library = useOnlineLibrary();

  useEffect(() => {
    if (artist && state.query.trim() !== artist) {
      dispatch({ type: "setQuery", query: artist });
    }
  }, [artist, state.query, dispatch]);

  if (!artist) {
    return (
      <section className="h-full overflow-y-auto px-4 pb-40 pt-[calc(env(safe-area-inset-top,0px)+68px)] md:px-12 md:pb-28 md:pt-20">
        <div className="mx-auto max-w-5xl">
          <SectionHeader eyebrow="Artist" title="歌手主页" description="从搜索结果点击歌手名称进入" />
        </div>
      </section>
    );
  }

  const hue = Math.abs([...artist].reduce((value, char) => (value * 31 + char.charCodeAt(0)) % 360, 0));

  return (
    <section className="h-full overflow-y-auto px-4 pb-40 pt-[calc(env(safe-area-inset-top,0px)+68px)] md:px-12 md:pb-28 md:pt-20">
      <div className="mx-auto max-w-5xl">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-end">
          <div
            className="flex h-28 w-28 shrink-0 items-center justify-center rounded-full border border-white/15 text-3xl font-semibold text-white shadow-2xl"
            style={{ background: `linear-gradient(135deg, hsl(${hue} 62% 48%), hsl(${(hue + 48) % 360} 60% 24%))` }}
          >
            {artist.slice(0, 1).toUpperCase()}
          </div>
          <div className="min-w-0">
            <div className="text-xs uppercase tracking-[0.18em] text-white/35">Artist</div>
            <h1 className="mt-1 truncate text-3xl font-semibold text-white">{artist}</h1>
            <p className="mt-2 text-sm text-white/45">
              {library.visibleRows.length} 个搜索结果 · 当前平台可播放曲目
            </p>
          </div>
        </div>

        <Panel className="mt-6 p-3" label="歌手平台">
          <PlatformTabs value={library.platform} onChange={library.setPlatform} />
        </Panel>

        <div className="mt-5">
          <TrackTable
            rows={library.visibleRows}
            loading={library.loading}
            error={library.error}
            onPlay={library.playRow}
            onOpenDetail={library.openDetail}
            onOpenArtist={(nextArtist) => {
              dispatch({ type: "setArtist", artist: nextArtist });
              dispatch({ type: "setQuery", query: nextArtist });
            }}
          />
        </div>
      </div>
    </section>
  );
}
