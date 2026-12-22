import type { LibraryRow } from "../hooks/useOnlineLibrary";

type Props = {
  rows: LibraryRow[];
  loading: boolean;
  error: string | null;
  emptyMessage?: string;
  emptyHint?: string;
  onPlay: (row: LibraryRow) => void;
  onOpenDetail: (row: LibraryRow) => void;
  onOpenArtist: (artist: string) => void;
};

export function TrackTable({
  rows,
  loading,
  error,
  emptyMessage,
  emptyHint,
  onPlay,
  onOpenDetail,
  onOpenArtist,
}: Props) {
  return (
    <div className="mt-4 overflow-hidden rounded-xl border border-white/10 bg-white/[0.045] backdrop-blur-xl">
      <div className="hidden grid-cols-[36px_minmax(0,1fr)_120px_80px] items-center gap-4 border-b border-white/[0.08] px-4 py-3 text-[11px] uppercase tracking-[0.12em] text-white/35 md:grid">
        <span>#</span>
        <span>歌曲名</span>
        <span>艺术家</span>
        <span className="text-right">时长</span>
      </div>
      {rows.length ? (
        rows.map((row, index) => (
          <button
            key={row.id}
            type="button"
            onClick={() => onPlay(row)}
            className="flex h-16 w-full items-center gap-4 border-b border-white/[0.06] px-4 text-left transition last:border-b-0 hover:bg-white/[0.07] focus-visible:bg-white/[0.09] focus-visible:outline-none"
          >
            <span className="hidden w-6 shrink-0 font-mono text-[11px] tabular-nums text-white/35 md:block">
              {String(index + 1).padStart(2, "0")}
            </span>
            <span
              role="button"
              tabIndex={0}
              aria-label={`打开 ${row.title} 正在播放`}
              onClick={(event) => {
                event.stopPropagation();
                onOpenDetail(row);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  event.stopPropagation();
                  onOpenDetail(row);
                }
              }}
              className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-white/10 bg-gradient-to-br from-rose-500/60 to-indigo-900/70 font-mono text-[10px] text-white/70 transition hover:scale-105 hover:border-white/30"
            >
              {("track" in row && row.track.imageUrl) || ("result" in row && row.result.imageUrl) ? (
                <img
                  key={"track" in row ? row.track.imageUrl : row.result.imageUrl}
                  src={"track" in row ? row.track.imageUrl : row.result.imageUrl}
                  alt=""
                  className="h-full w-full rounded-lg object-cover"
                  onError={(event) => {
                    event.currentTarget.style.display = "none";
                  }}
                />
              ) : (
                row.source.slice(0, 2)
              )}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm text-white/90">{row.title}</span>
              <span
                role="button"
                tabIndex={0}
                onClick={(event) => {
                  event.stopPropagation();
                  onOpenArtist(row.artist);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    event.stopPropagation();
                    onOpenArtist(row.artist);
                  }
                }}
                className="mt-0.5 block max-w-full cursor-pointer truncate text-xs text-white/45 transition hover:text-white"
              >
                {row.artist}
              </span>
            </span>
            <span className="hidden w-[120px] shrink-0 truncate text-xs text-white/50 sm:block">{row.album}</span>
            <span className="w-10 shrink-0 text-right text-xs tabular-nums text-white/45">{row.duration}</span>
          </button>
        ))
      ) : (
        <div className="flex min-h-48 flex-col items-center justify-center gap-2 px-6 text-center">
          <span className="text-sm text-white/70">
            {loading ? "正在搜索在线曲库..." : error || emptyMessage || "没有匹配结果"}
          </span>
          <span className="text-xs text-white/40">
            {error ? "换个关键词或平台试试" : emptyHint || "换个关键词试试"}
          </span>
        </div>
      )}
    </div>
  );
}
