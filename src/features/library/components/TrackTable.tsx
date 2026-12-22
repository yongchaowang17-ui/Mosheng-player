import { useState } from "react";
import { addTrack, TRACKS } from "../../../data/tracks";
import type { LibraryRow } from "../hooks/useOnlineLibrary";
import { downloadTrack } from "../../../lib/downloader";
import { remoteResultToTrack } from "../../../lib/remoteTrack";
import { usePlayer } from "../../../state/player";
import { DownloadIcon, PauseIcon, PlayIcon, ShuffleIcon } from "../../../components/Icons";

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
  const { state, dispatch, currentTrack } = usePlayer();
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  async function handleDownload(row: LibraryRow) {
    if (downloadingId === row.id) return;
    setDownloadingId(row.id);
    dispatch({ type: "showToast", message: `正在下载：${row.title}…` });
    try {
      const track = "track" in row ? row.track : remoteResultToTrack(row.result);
      const result = await downloadTrack(track, state.sources);
      dispatch({ type: "showToast", message: result });
    } catch (caught) {
      dispatch({
        type: "showToast",
        message: caught instanceof Error ? caught.message : "下载失败，请检查音源脚本",
      });
    } finally {
      setDownloadingId((current) => (current === row.id ? null : current));
    }
  }

  function enqueueAndPlay(shuffle: boolean) {
    if (!rows.length) return;
    const indices: number[] = [];
    for (const row of rows) {
      if ("track" in row && row.track) {
        const idx = TRACKS.findIndex((item) => item.id === row.id);
        if (idx >= 0) indices.push(idx);
      } else if ("result" in row && row.result) {
        const track = remoteResultToTrack(row.result);
        const existing = TRACKS.findIndex((item) => item.id === track.id);
        indices.push(existing >= 0 ? existing : addTrack(track));
      }
    }
    if (!indices.length) return;
    dispatch({ type: "setPlayMode", mode: shuffle ? "shuffle" : "repeat-all" });
    const targetIndex = shuffle
      ? indices[Math.floor(Math.random() * indices.length)]
      : indices[0];
    dispatch({ type: "selectTrack", index: targetIndex, autoPlay: true });
    dispatch({ type: "setView", view: "flow" });
  }

  return (
    <div className="mt-4">
      {rows.length ? (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => enqueueAndPlay(false)}
              className="inline-flex items-center gap-2 rounded-full accent-bg px-4 py-2 text-xs font-semibold text-white shadow-md transition hover:brightness-110 active:scale-95"
            >
              <PlayIcon className="h-3.5 w-3.5" />
              <span>全部播放</span>
            </button>
            <button
              type="button"
              onClick={() => enqueueAndPlay(true)}
              className="inline-flex items-center gap-2 rounded-full border border-white/12 bg-white/[0.08] px-4 py-2 text-xs font-medium text-white/90 transition hover:bg-white/[0.14] hover:text-white active:scale-95"
            >
              <ShuffleIcon className="h-3.5 w-3.5" />
              <span>随机播放</span>
            </button>
          </div>
          <span className="text-xs tabular-nums text-white/40">共 {rows.length} 首</span>
        </div>
      ) : null}

      <div className="overflow-hidden rounded-xl border border-white/10 bg-white/[0.045] backdrop-blur-xl">
        <div className="hidden grid-cols-[36px_minmax(0,1fr)_120px_48px_32px] items-center gap-4 border-b border-white/[0.08] px-4 py-3 text-[11px] uppercase tracking-[0.12em] text-white/35 md:grid">
          <span>#</span>
          <span>歌曲名</span>
          <span>专辑</span>
          <span className="text-right">时长</span>
          <span className="sr-only">下载</span>
        </div>
      {rows.length ? (
        rows.map((row, index) => {
          const isCurrent = row.id === currentTrack.id;
          const coverUrl = "track" in row ? row.track.imageUrl : row.result.imageUrl;
          return (
            <button
              key={row.id}
              type="button"
              onClick={() => onPlay(row)}
              className={`group flex h-16 w-full items-center gap-4 border-b border-white/[0.06] px-4 text-left transition last:border-b-0 focus-visible:bg-white/[0.09] focus-visible:outline-none ${
                isCurrent ? "bg-white/[0.08]" : "hover:bg-white/[0.07]"
              }`}
            >
              <span className="hidden w-6 shrink-0 items-center justify-center font-mono text-[11px] tabular-nums text-white/35 md:flex">
                {isCurrent ? (
                  <span className={`eq-bars ${state.isPlaying ? "" : "paused"}`}>
                    <span />
                    <span />
                    <span />
                  </span>
                ) : (
                  String(index + 1).padStart(2, "0")
                )}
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
                className="relative flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-lg border border-white/10 bg-gradient-to-br from-rose-500/60 to-indigo-900/70 font-mono text-[10px] text-white/70 transition group-hover:border-white/30"
              >
                {coverUrl ? (
                  <img
                    key={coverUrl}
                    src={coverUrl}
                    alt=""
                    className="h-full w-full object-cover"
                    onError={(event) => {
                      event.currentTarget.style.display = "none";
                    }}
                  />
                ) : (
                  row.source.slice(0, 2)
                )}
                <span className="absolute inset-0 flex items-center justify-center bg-black/45 text-white opacity-0 transition group-hover:opacity-100">
                  {isCurrent && state.isPlaying ? (
                    <PauseIcon className="h-4 w-4" />
                  ) : (
                    <PlayIcon className="ml-0.5 h-4 w-4" />
                  )}
                </span>
              </span>
              <span className="min-w-0 flex-1">
                <span className={`block truncate text-sm ${isCurrent ? "font-medium accent-text" : "text-white/90"}`}>
                  {row.title}
                </span>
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
              <span
                role="button"
                tabIndex={0}
                title="下载歌曲"
                aria-label={`下载 ${row.title}`}
                onClick={(event) => {
                  event.stopPropagation();
                  void handleDownload(row);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    event.stopPropagation();
                    void handleDownload(row);
                  }
                }}
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white/45 transition hover:bg-white/10 hover:text-white ${
                  downloadingId === row.id ? "animate-pulse accent-text" : ""
                }`}
              >
                <DownloadIcon className="h-4 w-4" />
              </span>
            </button>
          );
        })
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
    </div>
  );
}
