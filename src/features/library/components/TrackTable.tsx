import { useEffect, useRef, useState } from "react";
import { addTrack, TRACKS } from "../../../data/tracks";
import type { LibraryRow } from "../hooks/useOnlineLibrary";
import { downloadTrack } from "../../../lib/downloader";
import { remoteResultToTrack } from "../../../lib/remoteTrack";
import { usePlayer } from "../../../state/player";
import { DownloadIcon, HeartIcon, PauseIcon, PlayIcon, ShuffleIcon } from "../../../components/Icons";
import type { Track } from "../../../types";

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

function ensureRowTrack(row: LibraryRow): Track {
  const track = "track" in row ? row.track : remoteResultToTrack(row.result);
  if (!TRACKS.some((item) => item.id === track.id)) {
    addTrack(track);
  }
  return track;
}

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
  const [batchDownloading, setBatchDownloading] = useState<{ current: number; total: number } | null>(null);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [playlistModalRows, setPlaylistModalRows] = useState<LibraryRow[] | null>(null);
  const [newListName, setNewListName] = useState("");

  const longPressTimerRef = useRef<number | null>(null);
  const longPressOriginRef = useRef<{ x: number; y: number } | null>(null);
  const longPressTriggeredRef = useRef(false);

  // 列表切换时清理不存在的选中项
  useEffect(() => {
    const validIds = new Set(rows.map((row) => row.id));
    setSelectedIds((prev) => {
      let changed = false;
      const next = new Set<string>();
      prev.forEach((id) => {
        if (validIds.has(id)) next.add(id);
        else changed = true;
      });
      return changed ? next : prev;
    });
  }, [rows]);

  function clearLongPress() {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    longPressOriginRef.current = null;
  }

  function handlePointerDownRow(event: React.PointerEvent, rowId: string) {
    if (selectionMode) return;
    if (event.button !== 0) return;
    longPressTriggeredRef.current = false;
    longPressOriginRef.current = { x: event.clientX, y: event.clientY };
    clearLongPress();
    longPressOriginRef.current = { x: event.clientX, y: event.clientY };
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTriggeredRef.current = true;
      setSelectionMode(true);
      setSelectedIds(new Set([rowId]));
      if (typeof navigator !== "undefined" && "vibrate" in navigator) {
        try {
          navigator.vibrate(18);
        } catch {
          // 忽略不支持震动的环境
        }
      }
    }, 420);
  }

  function handlePointerMoveRow(event: React.PointerEvent) {
    const origin = longPressOriginRef.current;
    if (!origin) return;
    if (Math.hypot(event.clientX - origin.x, event.clientY - origin.y) > 10) {
      clearLongPress();
    }
  }

  function toggleRowSelected(rowId: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(rowId)) next.delete(rowId);
      else next.add(rowId);
      return next;
    });
  }

  function exitSelectionMode() {
    setSelectionMode(false);
    setSelectedIds(new Set());
  }

  function toggleSelectAll() {
    if (selectedIds.size >= rows.length && rows.length > 0) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(rows.map((row) => row.id)));
    }
  }

  const selectedRows = rows.filter((row) => selectedIds.has(row.id));

  function handleToggleFavorite(row: LibraryRow) {
    const track = ensureRowTrack(row);
    const liked = !state.favorites.includes(track.id);
    dispatch({ type: "toggleFavorite", trackId: track.id });
    dispatch({
      type: "showToast",
      message: liked ? `已喜欢：${track.title}` : `已取消喜欢：${track.title}`,
    });
  }

  async function handleDownload(row: LibraryRow) {
    if (downloadingId === row.id) return;
    setDownloadingId(row.id);
    dispatch({ type: "showToast", message: `正在下载：${row.title}…` });
    try {
      const track = ensureRowTrack(row);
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

  function enqueueAndPlayRows(targetRows: LibraryRow[], shuffle: boolean) {
    if (!targetRows.length) return;
    const indices: number[] = [];
    for (const row of targetRows) {
      const track = ensureRowTrack(row);
      const idx = TRACKS.findIndex((item) => item.id === track.id);
      if (idx >= 0) indices.push(idx);
    }
    if (!indices.length) return;
    dispatch({ type: "setPlayMode", mode: shuffle ? "shuffle" : "repeat-all" });
    const targetIndex = shuffle
      ? indices[Math.floor(Math.random() * indices.length)]
      : indices[0];
    dispatch({ type: "selectTrack", index: targetIndex, autoPlay: true });
    dispatch({ type: "setView", view: "flow" });
  }

  function handleBatchFavorite() {
    if (!selectedRows.length) return;
    const trackIds = selectedRows.map((row) => ensureRowTrack(row).id);
    dispatch({ type: "addFavorites", trackIds });
    dispatch({ type: "showToast", message: `已将 ${trackIds.length} 首歌曲加入我喜欢` });
    exitSelectionMode();
  }

  function handleBatchQueue() {
    if (!selectedRows.length) return;
    const tracks = selectedRows.map((row) => ensureRowTrack(row));
    enqueueAndPlayRows(selectedRows, false);
    dispatch({ type: "showToast", message: `已导入 ${tracks.length} 首歌曲到播放列表` });
    exitSelectionMode();
  }

  async function handleBatchDownload() {
    if (!selectedRows.length || batchDownloading) return;
    const queue = [...selectedRows];
    setBatchDownloading({ current: 0, total: queue.length });
    let success = 0;
    let failed = 0;
    for (let i = 0; i < queue.length; i += 1) {
      const row = queue[i];
      setBatchDownloading({ current: i + 1, total: queue.length });
      setDownloadingId(row.id);
      try {
        const track = ensureRowTrack(row);
        await downloadTrack(track, state.sources);
        success += 1;
      } catch {
        failed += 1;
      }
    }
    setDownloadingId(null);
    setBatchDownloading(null);
    dispatch({
      type: "showToast",
      message: failed
        ? `批量下载完成：成功 ${success} 首，失败 ${failed} 首`
        : `批量下载完成：已保存 ${success} 首歌曲`,
    });
    exitSelectionMode();
  }

  function handleAddRowsToPlaylist(listId: string, listName: string) {
    if (!playlistModalRows?.length) return;
    const trackIds = playlistModalRows.map((row) => ensureRowTrack(row).id);
    dispatch({ type: "addTracksToList", listId, trackIds });
    dispatch({
      type: "showToast",
      message: `已添加 ${trackIds.length} 首歌曲到「${listName}」`,
    });
    setPlaylistModalRows(null);
    if (selectionMode) exitSelectionMode();
  }

  function handleCreateListAndAdd() {
    if (!playlistModalRows?.length) return;
    const name = newListName.trim() || `歌单 ${state.customLists.length + 1}`;
    const trackIds = playlistModalRows.map((row) => ensureRowTrack(row).id);
    dispatch({ type: "createList", name, initialTrackIds: trackIds });
    dispatch({
      type: "showToast",
      message: `已新建歌单「${name}」并导入 ${trackIds.length} 首歌曲`,
    });
    setNewListName("");
    setPlaylistModalRows(null);
    if (selectionMode) exitSelectionMode();
  }

  return (
    <div className="mt-4">
      {rows.length ? (
        selectionMode ? (
          <div className="mb-3 space-y-2.5 rounded-2xl border border-white/12 bg-white/[0.06] p-3 backdrop-blur-xl">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={toggleSelectAll}
                  className="rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-medium text-white/90 transition hover:bg-white/15"
                >
                  {selectedIds.size >= rows.length ? "取消全选" : "全选"}
                </button>
                <span className="text-xs font-medium text-white/75 tabular-nums">
                  已选 {selectedRows.length} / {rows.length} 首
                </span>
              </div>
              <button
                type="button"
                onClick={exitSelectionMode}
                className="rounded-full px-3 py-1 text-xs text-white/60 transition hover:bg-white/10 hover:text-white"
              >
                完成
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={!selectedRows.length}
                onClick={handleBatchQueue}
                className="inline-flex items-center gap-1.5 rounded-full accent-bg px-3.5 py-1.5 text-xs font-semibold text-white transition hover:brightness-110 disabled:opacity-40"
              >
                <PlayIcon className="h-3.5 w-3.5" />
                <span>导入播放</span>
              </button>
              <button
                type="button"
                disabled={!selectedRows.length}
                onClick={handleBatchFavorite}
                className="inline-flex items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.08] px-3.5 py-1.5 text-xs font-medium text-white/90 transition hover:bg-white/[0.14] disabled:opacity-40"
              >
                <HeartIcon className="h-3.5 w-3.5" />
                <span>我喜欢</span>
              </button>
              <button
                type="button"
                disabled={!selectedRows.length}
                onClick={() => setPlaylistModalRows(selectedRows)}
                className="inline-flex items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.08] px-3.5 py-1.5 text-xs font-medium text-white/90 transition hover:bg-white/[0.14] disabled:opacity-40"
              >
                <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                  <path d="M12 5v14M5 12h14" />
                </svg>
                <span>添加到歌单</span>
              </button>
              <button
                type="button"
                disabled={!selectedRows.length || Boolean(batchDownloading)}
                onClick={() => void handleBatchDownload()}
                className="inline-flex items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.08] px-3.5 py-1.5 text-xs font-medium text-white/90 transition hover:bg-white/[0.14] disabled:opacity-40"
              >
                <DownloadIcon className="h-3.5 w-3.5" />
                <span>
                  {batchDownloading
                    ? `下载中 ${batchDownloading.current}/${batchDownloading.total}`
                    : "批量下载"}
                </span>
              </button>
            </div>
          </div>
        ) : (
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => enqueueAndPlayRows(rows, false)}
                className="inline-flex items-center gap-2 rounded-full accent-bg px-4 py-2 text-xs font-semibold text-white shadow-md transition hover:brightness-110 active:scale-95"
              >
                <PlayIcon className="h-3.5 w-3.5" />
                <span>全部播放</span>
              </button>
              <button
                type="button"
                onClick={() => enqueueAndPlayRows(rows, true)}
                className="inline-flex items-center gap-2 rounded-full border border-white/12 bg-white/[0.08] px-3.5 py-2 text-xs font-medium text-white/90 transition hover:bg-white/[0.14] hover:text-white active:scale-95"
              >
                <ShuffleIcon className="h-3.5 w-3.5" />
                <span>随机</span>
              </button>
              <button
                type="button"
                onClick={() => setSelectionMode(true)}
                className="inline-flex items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.06] px-3.5 py-2 text-xs font-medium text-white/80 transition hover:bg-white/[0.12] hover:text-white active:scale-95"
              >
                <span>多选</span>
              </button>
            </div>
            <span className="text-xs tabular-nums text-white/40">共 {rows.length} 首 · 长按可多选</span>
          </div>
        )
      ) : null}

      <div className="overflow-hidden rounded-xl border border-white/10 bg-white/[0.045] backdrop-blur-xl">
        <div className="hidden grid-cols-[36px_minmax(0,1fr)_120px_48px_104px] items-center gap-4 border-b border-white/[0.08] px-4 py-3 text-[11px] uppercase tracking-[0.12em] text-white/35 md:grid">
          <span>#</span>
          <span>歌曲名</span>
          <span>专辑</span>
          <span className="text-right">时长</span>
          <span className="text-right">操作</span>
        </div>
        {rows.length ? (
          rows.map((row, index) => {
            const isCurrent = row.id === currentTrack.id;
            const isLiked = state.favorites.includes(row.id);
            const isSelected = selectedIds.has(row.id);
            const coverUrl = "track" in row ? row.track.imageUrl : row.result.imageUrl;
            return (
              <button
                key={row.id}
                type="button"
                onPointerDown={(event) => handlePointerDownRow(event, row.id)}
                onPointerMove={handlePointerMoveRow}
                onPointerUp={clearLongPress}
                onPointerCancel={clearLongPress}
                onContextMenu={(event) => {
                  event.preventDefault();
                  setSelectionMode(true);
                  setSelectedIds((prev) => new Set(prev).add(row.id));
                }}
                onClick={() => {
                  if (longPressTriggeredRef.current) {
                    longPressTriggeredRef.current = false;
                    return;
                  }
                  if (selectionMode) {
                    toggleRowSelected(row.id);
                    return;
                  }
                  onPlay(row);
                }}
                className={`group flex h-16 w-full select-none items-center gap-3 border-b border-white/[0.06] px-3.5 text-left transition last:border-b-0 focus-visible:bg-white/[0.09] focus-visible:outline-none md:gap-4 md:px-4 ${
                  isSelected
                    ? "bg-white/[0.11]"
                    : isCurrent
                      ? "bg-white/[0.08]"
                      : "hover:bg-white/[0.07]"
                }`}
              >
                {selectionMode ? (
                  <span
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition ${
                      isSelected
                        ? "border-transparent accent-bg text-white"
                        : "border-white/30 bg-white/[0.04]"
                    }`}
                    aria-hidden="true"
                  >
                    {isSelected ? (
                      <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M5 13l4 4L19 7" />
                      </svg>
                    ) : null}
                  </span>
                ) : (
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
                )}

                <span
                  role="button"
                  tabIndex={0}
                  aria-label={`打开 ${row.title} 正在播放`}
                  onClick={(event) => {
                    if (selectionMode) return;
                    event.stopPropagation();
                    onOpenDetail(row);
                  }}
                  onKeyDown={(event) => {
                    if (selectionMode) return;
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
                  {!selectionMode ? (
                    <span className="absolute inset-0 flex items-center justify-center bg-black/45 text-white opacity-0 transition group-hover:opacity-100">
                      {isCurrent && state.isPlaying ? (
                        <PauseIcon className="h-4 w-4" />
                      ) : (
                        <PlayIcon className="ml-0.5 h-4 w-4" />
                      )}
                    </span>
                  ) : null}
                </span>

                <span className="min-w-0 flex-1">
                  <span className={`block truncate text-sm ${isCurrent ? "font-medium accent-text" : "text-white/90"}`}>
                    {row.title}
                  </span>
                  <span
                    role="button"
                    tabIndex={0}
                    onClick={(event) => {
                      if (selectionMode) return;
                      event.stopPropagation();
                      onOpenArtist(row.artist);
                    }}
                    onKeyDown={(event) => {
                      if (selectionMode) return;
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
                <span className="hidden w-10 shrink-0 text-right text-xs tabular-nums text-white/45 sm:block">{row.duration}</span>

                {!selectionMode ? (
                  <span className="flex shrink-0 items-center gap-0.5">
                    <span
                      role="button"
                      tabIndex={0}
                      title={isLiked ? "取消喜欢" : "添加到我喜欢"}
                      aria-label={isLiked ? `取消喜欢 ${row.title}` : `喜欢 ${row.title}`}
                      onClick={(event) => {
                        event.stopPropagation();
                        handleToggleFavorite(row);
                      }}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          event.stopPropagation();
                          handleToggleFavorite(row);
                        }
                      }}
                      className={`flex h-8 w-8 items-center justify-center rounded-full transition hover:bg-white/10 ${
                        isLiked ? "accent-text" : "text-white/45 hover:text-white"
                      }`}
                    >
                      <HeartIcon
                        className="h-4 w-4"
                        fill={isLiked ? "var(--accent-dynamic)" : "none"}
                        stroke={isLiked ? "var(--accent-dynamic)" : "currentColor"}
                      />
                    </span>
                    <span
                      role="button"
                      tabIndex={0}
                      title="添加到歌单"
                      aria-label={`添加 ${row.title} 到歌单`}
                      onClick={(event) => {
                        event.stopPropagation();
                        setPlaylistModalRows([row]);
                      }}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          event.stopPropagation();
                          setPlaylistModalRows([row]);
                        }
                      }}
                      className="flex h-8 w-8 items-center justify-center rounded-full text-white/45 transition hover:bg-white/10 hover:text-white"
                    >
                      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                        <path d="M12 5v14M5 12h14" />
                      </svg>
                    </span>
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
                      className={`flex h-8 w-8 items-center justify-center rounded-full text-white/45 transition hover:bg-white/10 hover:text-white ${
                        downloadingId === row.id ? "animate-pulse accent-text" : ""
                      }`}
                    >
                      <DownloadIcon className="h-4 w-4" />
                    </span>
                  </span>
                ) : (
                  <span className="w-10 shrink-0 text-right text-xs tabular-nums text-white/45">{row.duration}</span>
                )}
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

      {playlistModalRows ? (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-4 backdrop-blur-sm sm:items-center"
          onClick={() => setPlaylistModalRows(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-white/12 bg-[#18181f]/95 p-5 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-white">
                添加到歌单（{playlistModalRows.length} 首）
              </h3>
              <button
                type="button"
                onClick={() => setPlaylistModalRows(null)}
                className="rounded-full px-2.5 py-1 text-xs text-white/55 hover:bg-white/10 hover:text-white"
              >
                关闭
              </button>
            </div>

            <div className="mt-4 flex gap-2">
              <input
                type="text"
                value={newListName}
                onChange={(event) => setNewListName(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") handleCreateListAndAdd();
                }}
                placeholder="输入新歌单名称…"
                className="min-w-0 flex-1 rounded-xl border border-white/12 bg-white/[0.06] px-3 py-2 text-sm text-white outline-none placeholder:text-white/35 focus:border-white/30"
              />
              <button
                type="button"
                onClick={handleCreateListAndAdd}
                className="shrink-0 rounded-xl accent-bg px-4 py-2 text-xs font-semibold text-white transition hover:brightness-110"
              >
                新建并导入
              </button>
            </div>

            <div className="mt-4 max-h-56 space-y-1.5 overflow-y-auto">
              {state.customLists.length ? (
                state.customLists.map((list) => (
                  <button
                    key={list.id}
                    type="button"
                    onClick={() => handleAddRowsToPlaylist(list.id, list.name)}
                    className="flex w-full items-center justify-between rounded-xl border border-white/[0.07] bg-white/[0.04] px-3.5 py-2.5 text-left transition hover:bg-white/[0.1]"
                  >
                    <span className="truncate text-sm font-medium text-white/90">{list.name}</span>
                    <span className="ml-3 shrink-0 text-xs tabular-nums text-white/45">
                      {list.trackIds.length} 首
                    </span>
                  </button>
                ))
              ) : (
                <p className="py-6 text-center text-xs text-white/40">
                  还没有自建歌单，可在上方直接新建并导入
                </p>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
