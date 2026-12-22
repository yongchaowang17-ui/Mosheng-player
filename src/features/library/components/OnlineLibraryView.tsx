import { useEffect, useRef, useState } from "react";
import { PLATFORMS, useOnlineLibrary } from "../hooks/useOnlineLibrary";
import { TrackTable } from "./TrackTable";
import { usePlayer } from "../../../state/player";
import { SectionHeader } from "../../../components/common/SectionHeader";
import { SearchResultsHighlights } from "./SearchResultsHighlights";

export function OnlineLibraryView() {
  const { dispatch } = usePlayer();
  const {
    platform,
    setPlatform,
    query,
    loading,
    loadingMore,
    hasMore,
    page,
    loadMore,
    error,
    visibleRows,
    playRow,
    openDetail,
  } = useOnlineLibrary();
  const [platformDrawerOpen, setPlatformDrawerOpen] = useState(false);
  const loadMoreRef = useRef<HTMLDivElement | null>(null);
  const activePlatform = PLATFORMS.find((item) => item.id === platform);
  const searchActive = Boolean(query.trim());
  const showFullHeader = !searchActive || platformDrawerOpen;

  useEffect(() => {
    if (!platformDrawerOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPlatformDrawerOpen(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [platformDrawerOpen]);

  useEffect(() => {
    const sentinel = loadMoreRef.current;
    if (!sentinel || platform === "local" || !hasMore || !visibleRows.length) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) loadMore();
      },
      { rootMargin: "280px 0px" },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMore, loadMore, platform, visibleRows.length]);

  return (
    <section className="h-full overflow-y-auto px-4 pb-40 pt-[calc(env(safe-area-inset-top,0px)+68px)] md:px-12 md:pb-28 md:pt-20">
      <div className="mx-auto max-w-5xl">
        {showFullHeader ? (
          <SectionHeader
            eyebrow="Online Library"
            title="在线曲库"
            description="选择平台后输入歌名、歌手或专辑开始搜索"
            onTitleClick={() => setPlatformDrawerOpen(true)}
          />
        ) : (
          <button
            type="button"
            onClick={() => setPlatformDrawerOpen(true)}
            className="flex w-full items-center justify-between gap-3 rounded-lg px-1 py-1 text-left transition hover:bg-white/[0.05]"
          >
            <span className="text-sm font-medium text-white/85">在线曲库</span>
            <span className="flex min-w-0 items-center gap-1.5 text-xs text-white/45">
              <span className="truncate">{activePlatform?.label ?? "选择平台"}</span>
              <span aria-hidden="true">⌄</span>
            </span>
          </button>
        )}
        <SearchResultsHighlights
          rows={visibleRows}
          onPlay={playRow}
          onOpenArtist={(artist) => {
            dispatch({ type: "setArtist", artist });
            dispatch({ type: "setQuery", query: artist });
            dispatch({ type: "setView", view: "artist" });
          }}
        />
        <TrackTable
          rows={visibleRows}
          loading={loading}
          error={error}
          emptyMessage={query ? "没有匹配结果" : "输入关键词后搜索在线曲库"}
          emptyHint={query ? "换个关键词或平台试试" : "搜索结果会显示在这里"}
          onPlay={playRow}
          onOpenDetail={openDetail}
          onOpenArtist={(artist) => {
            dispatch({ type: "setArtist", artist });
            dispatch({ type: "setQuery", query: artist });
            dispatch({ type: "setView", view: "artist" });
          }}
        />
        {platform !== "local" && hasMore && visibleRows.length ? (
          <div ref={loadMoreRef} className="h-px" aria-hidden="true" />
        ) : null}
        {loadingMore ? (
          <p className="py-4 text-center text-xs text-white/40" role="status">
            正在加载第 {page + 1} 页...
          </p>
        ) : null}
      </div>

      <div
        className={`fixed inset-0 z-40 bg-black/40 transition-opacity ${
          platformDrawerOpen ? "pointer-events-auto opacity-100" : "pointer-events-none opacity-0"
        }`}
        onClick={() => setPlatformDrawerOpen(false)}
        onMouseDown={() => setPlatformDrawerOpen(false)}
        onPointerDown={() => setPlatformDrawerOpen(false)}
        aria-hidden="true"
      />
      <aside
        className={`platform-drawer ${platformDrawerOpen ? "open" : ""}`}
        aria-hidden={!platformDrawerOpen}
        aria-label="音源平台"
        style={{ visibility: platformDrawerOpen ? "visible" : "hidden" }}
      >
        <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-4">
          <div>
            <h3 className="text-sm font-medium text-white">音源平台</h3>
            <p className="mt-0.5 text-[11px] text-white/40">选择在线搜索与播放使用的平台</p>
          </div>
          <button
            type="button"
            onClick={() => setPlatformDrawerOpen(false)}
            onMouseDown={() => setPlatformDrawerOpen(false)}
            onPointerDown={() => setPlatformDrawerOpen(false)}
            className="rounded-full px-3 py-1.5 text-xs font-medium text-white/70 transition hover:bg-white/10 hover:text-white"
          >
            完成
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-3">
          {PLATFORMS.map((item) => {
            const active = item.id === platform;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setPlatform(item.id);
                  setPlatformDrawerOpen(false);
                }}
                className={`flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left transition hover:bg-white/[0.08] ${
                  active ? "bg-white/[0.12]" : ""
                }`}
              >
                <span
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border font-mono text-[11px] ${
                    active ? "border-[var(--accent-dynamic)] accent-text" : "border-white/10 bg-white/[0.06] text-white/55"
                  }`}
                >
                  {item.id === "local" ? "本" : item.label.slice(0, 2)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className={`block truncate text-sm ${active ? "font-medium text-white" : "text-white/85"}`}>
                    {item.label}
                  </span>
                  <span className="mt-0.5 block truncate text-[11px] text-white/40">{item.detail}</span>
                </span>
                {active ? <span className="shrink-0 text-sm font-semibold accent-text">✓</span> : null}
              </button>
            );
          })}
        </div>
      </aside>
    </section>
  );
}
