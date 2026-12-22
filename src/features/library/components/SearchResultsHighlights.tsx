import type { LibraryRow } from "../hooks/useOnlineLibrary";

type Props = {
  rows: LibraryRow[];
  onPlay: (row: LibraryRow) => void;
  onOpenArtist: (artist: string) => void;
};

function rowImage(row: LibraryRow): string | undefined {
  return "track" in row ? row.track.imageUrl : row.result.imageUrl;
}

export function SearchResultsHighlights({ rows, onPlay, onOpenArtist }: Props) {
  if (!rows.length) return null;
  const artist = rows[0].artist;
  const songs = rows.slice(0, 6);

  return (
    <div className="mt-6">
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-semibold text-white">最佳结果</h3>
        <span className="text-xs text-white/35">Apple Music style</span>
      </div>

      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <button
          type="button"
          onClick={() => onOpenArtist(artist)}
          className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.055] p-3 text-left backdrop-blur-xl transition hover:bg-white/[0.09]"
        >
          <span
            className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full border border-white/10 text-lg font-semibold text-white"
            style={{ background: "linear-gradient(135deg, #fa586a, #4f46e5)" }}
          >
            {artist.slice(0, 1).toUpperCase()}
          </span>
          <span className="min-w-0">
            <span className="block truncate text-sm text-white">{artist}</span>
            <span className="mt-1 block text-xs text-white/45">艺人 · 查看歌手主页</span>
          </span>
          <span className="ml-auto text-white/40">›</span>
        </button>

        {songs.slice(0, 2).map((row) => (
          <button
            key={`best-${row.id}`}
            type="button"
            onClick={() => onPlay(row)}
            className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.055] p-3 text-left backdrop-blur-xl transition hover:bg-white/[0.09]"
          >
            <span className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-white/10 bg-gradient-to-br from-rose-500/60 to-indigo-900/70">
              {rowImage(row) ? (
                <img src={rowImage(row)} alt="" className="h-full w-full object-cover" onError={(event) => { event.currentTarget.style.display = "none"; }} />
              ) : (
                <span className="font-mono text-xs text-white/70">{row.title.slice(0, 1)}</span>
              )}
            </span>
            <span className="min-w-0">
              <span className="block truncate text-sm text-white">{row.title}</span>
              <span className="mt-1 block truncate text-xs text-white/45">歌曲 · {row.artist}</span>
            </span>
          </button>
        ))}
      </div>

      <div className="mt-7 flex items-center justify-between">
        <h3 className="text-lg font-semibold text-white">歌曲</h3>
        <span className="text-xs text-white/35">{rows.length} 个结果</span>
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {songs.map((row) => (
          <button
            key={`song-${row.id}`}
            type="button"
            onClick={() => onPlay(row)}
            className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.055] p-3 text-left backdrop-blur-xl transition hover:bg-white/[0.09]"
          >
            <span className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-white/10 bg-gradient-to-br from-rose-500/60 to-indigo-900/70">
              {rowImage(row) ? (
                <img src={rowImage(row)} alt="" className="h-full w-full object-cover" onError={(event) => { event.currentTarget.style.display = "none"; }} />
              ) : (
                <span className="font-mono text-[10px] text-white/70">{row.title.slice(0, 1)}</span>
              )}
            </span>
            <span className="min-w-0">
              <span className="block truncate text-sm text-white">{row.title}</span>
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
                className="mt-1 block max-w-full cursor-pointer truncate text-xs text-white/45 hover:text-white"
              >
                {row.artist}
              </span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
