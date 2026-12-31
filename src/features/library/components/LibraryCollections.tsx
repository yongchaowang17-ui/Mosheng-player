import { useEffect, useRef, useState } from "react";
import { addTrack, TRACKS } from "../../../data/tracks";
import {
  clearDownloadHistory,
  removeDownloadRecords,
  useDownloadHistory,
  type DownloadRecord,
} from "../../../lib/downloadHistory";
import { downloadTrack } from "../../../lib/downloader";
import { usePlayer } from "../../../state/player";
import { DownloadIcon, HeartIcon, PauseIcon, PlayIcon } from "../../../components/Icons";
import { Panel } from "../../../components/common/Panel";
import type { Track } from "../../../types";

export type CollectionTab = "history" | "favorites" | "lists" | "downloads";

const TABS: Array<{ id: CollectionTab; label: string }> = [
  { id: "favorites", label: "我喜欢" },
  { id: "lists", label: "我的歌单" },
  { id: "history", label: "播放记录" },
  { id: "downloads", label: "下载记录" },
];

function formatDownloadedAt(timestamp: number): string {
  const date = new Date(timestamp);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function recordToFallbackTrack(record: DownloadRecord): Track {
  return {
    id: record.id,
    title: record.title,
    artist: record.artist,
    album: record.album || "已下载",
    imageUrl: record.imageUrl,
    duration: record.duration || "0:00",
    current: "0:00",
    source: record.filePath ? "本地已下载" : "下载记录",
    rawHsl: { h: 160, s: 40, l: 38 },
    cover: "linear-gradient(135deg, #064e3b 0%, #115e59 50%, #0f172a 100%)",
    lyrics: [record.title, record.artist],
  };
}

type Props = {
  activeTab?: CollectionTab;
  onTabChange?: (tab: CollectionTab) => void;
};

export function LibraryCollections({ activeTab, onTabChange }: Props = {}) {
  const { state, dispatch } = usePlayer();
  const [internalCollection, setInternalCollection] = useState<CollectionTab>(activeTab ?? "favorites");
  const collection = activeTab ?? internalCollection;
  const setCollection = (next: CollectionTab) => {
    setInternalCollection(next);
    onTabChange?.(next);
    setSelectionMode(false);
    setSelectedIds(new Set());
  };

  const [activeListId, setActiveListId] = useState<string | null>(state.customLists[0]?.id ?? null);
  const [newListName, setNewListName] = useState("");
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [batchDownloading, setBatchDownloading] = useState<{ current: number; total: number } | null>(null);
  const [playlistModalTracks, setPlaylistModalTracks] = useState<Track[] | null>(null);
  const [modalListName, setModalListName] = useState("");
  const downloadRecords = useDownloadHistory();
  const downloadRecordById = new Map(downloadRecords.map((item) => [item.id, item]));

  const longPressTimerRef = useRef<number | null>(null);
  const longPressOriginRef = useRef<{ x: number; y: number } | null>(null);
  const longPressTriggeredRef = useRef(false);

  // 确保 activeListId 始终指向有效歌单
  useEffect(() => {
    if (!state.customLists.length) {
      if (activeListId !== null) setActiveListId(null);
      return;
    }
    if (!activeListId || !state.customLists.some((list) => list.id === activeListId)) {
      setActiveListId(state.customLists[0].id);
    }
  }, [state.customLists, activeListId]);

  const ids =
    collection === "history"
      ? state.playHistory
      : collection === "favorites"
        ? state.favorites
        : collection === "downloads"
          ? downloadRecords.map((item) => item.id)
          : state.customLists.find((list) => list.id === activeListId)?.trackIds ?? [];
  const tracks = ids
    .map((id) => {
      const existing = TRACKS.find((track) => track.id === id);
      if (existing) return existing;
      if (collection === "downloads") {
        const record = downloadRecordById.get(id);
        return record ? recordToFallbackTrack(record) : undefined;
      }
      return undefined;
    })
    .filter((track): track is Track => Boolean(track));
  const currentTrack = TRACKS[state.currentIndex];

  useEffect(() => {
    const valid = new Set(tracks.map((item) => item.id));
    setSelectedIds((prev) => {
      let changed = false;
      const next = new Set<string>();
      prev.forEach((id) => {
        if (valid.has(id)) next.add(id);
        else changed = true;
      });
      return changed ? next : prev;
    });
  }, [ids.length, collection, activeListId]);

  const selectedTracks = tracks.filter((track) => selectedIds.has(track.id));

  function clearLongPress() {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    longPressOriginRef.current = null;
  }

  function handlePointerDownRow(event: React.PointerEvent, trackId: string) {
    if (selectionMode || event.button !== 0) return;
    longPressTriggeredRef.current = false;
    clearLongPress();
    longPressOriginRef.current = { x: event.clientX, y: event.clientY };
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTriggeredRef.current = true;
      setSelectionMode(true);
      setSelectedIds(new Set([trackId]));
      if (typeof navigator !== "undefined" && "vibrate" in navigator) {
        try {
          navigator.vibrate(18);
        } catch {
          // 忽略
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

  function toggleSelected(trackId: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(trackId)) next.delete(trackId);
      else next.add(trackId);
      return next;
    });
  }

  function exitSelectionMode() {
    setSelectionMode(false);
    setSelectedIds(new Set());
  }

  function toggleSelectAll() {
    if (selectedIds.size >= tracks.length && tracks.length > 0) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(tracks.map((track) => track.id)));
    }
  }

  function playTrack(track: Track) {
    let index = TRACKS.findIndex((item) => item.id === track.id);
    if (index < 0) {
      index = addTrack(track);
    }
    dispatch({ type: "selectTrack", index, autoPlay: true });
    dispatch({ type: "setView", view: "flow" });
  }

  function handleDeleteTrackIds(targetIds: string[]) {
    if (!targetIds.length) return;
    if (collection === "favorites") {
      dispatch({ type: "removeFavorites", trackIds: targetIds });
      dispatch({ type: "showToast", message: `已从我喜欢移除 ${targetIds.length} 首歌曲` });
    } else if (collection === "history") {
      dispatch({ type: "removeHistoryTracks", trackIds: targetIds });
      dispatch({ type: "showToast", message: `已删除 ${targetIds.length} 条播放记录` });
    } else if (collection === "downloads") {
      removeDownloadRecords(targetIds);
      dispatch({ type: "showToast", message: `已移除 ${targetIds.length} 条下载记录` });
    } else if (collection === "lists" && activeListId) {
      dispatch({ type: "removeTracksFromList", listId: activeListId, trackIds: targetIds });
      dispatch({ type: "showToast", message: `已从当前歌单移除 ${targetIds.length} 首歌曲` });
    }
  }

  async function handleDownloadSingle(track: Track) {
    if (downloadingId === track.id) return;
    setDownloadingId(track.id);
    dispatch({ type: "showToast", message: `正在下载：${track.title}…` });
    try {
      const result = await downloadTrack(track, state.sources);
      dispatch({ type: "showToast", message: result });
    } catch (caught) {
      dispatch({
        type: "showToast",
        message: caught instanceof Error ? caught.message : "下载失败，请检查音源脚本",
      });
    } finally {
      setDownloadingId((current) => (current === track.id ? null : current));
    }
  }

  async function handleBatchDownload() {
    if (!selectedTracks.length || batchDownloading) return;
    const queue = [...selectedTracks];
    setBatchDownloading({ current: 0, total: queue.length });
    let success = 0;
    let failed = 0;
    for (let i = 0; i < queue.length; i += 1) {
      const track = queue[i];
      setBatchDownloading({ current: i + 1, total: queue.length });
      setDownloadingId(track.id);
      try {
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

  function handleAddTracksToList(listId: string, listName: string) {
    if (!playlistModalTracks?.length) return;
    const trackIds = playlistModalTracks.map((track) => track.id);
    dispatch({ type: "addTracksToList", listId, trackIds });
    dispatch({ type: "showToast", message: `已添加 ${trackIds.length} 首歌曲到「${listName}」` });
    setPlaylistModalTracks(null);
    if (selectionMode) exitSelectionMode();
  }

  function handleCreateListFromModal() {
    if (!playlistModalTracks?.length) return;
    const name = modalListName.trim() || `歌单 ${state.customLists.length + 1}`;
    const trackIds = playlistModalTracks.map((track) => track.id);
    dispatch({ type: "createList", name, initialTrackIds: trackIds });
    dispatch({ type: "showToast", message: `已新建歌单「${name}」并导入 ${trackIds.length} 首歌曲` });
    setModalListName("");
    setPlaylistModalTracks(null);
    if (selectionMode) exitSelectionMode();
  }

  return (
    <Panel className="mt-5 overflow-hidden" label="曲库收藏与记录">
      <div className="flex flex-wrap items-center gap-2 border-b border-white/[0.08] px-4 py-3">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setCollection(tab.id)}
            className={`rounded-full px-3 py-1.5 text-xs transition ${
              collection === tab.id ? "bg-white text-[#0b0b0f]" : "text-white/50 hover:bg-white/10 hover:text-white"
            }`}
          >
            {tab.label}
          </button>
        ))}
        <div className="ml-auto flex items-center gap-2">
          {collection === "downloads" && downloadRecords.length && !selectionMode ? (
            <button
              type="button"
              onClick={() => {
                clearDownloadHistory();
                dispatch({ type: "showToast", message: "已清空下载记录（本地文件保留）" });
              }}
              className="rounded-full border border-white/12 bg-white/[0.06] px-2.5 py-1 text-[11px] text-white/65 transition hover:bg-rose-500/15 hover:text-rose-200"
            >
              清空记录
            </button>
          ) : null}
          {tracks.length && !selectionMode ? (
            <button
              type="button"
              onClick={() => setSelectionMode(true)}
              className="rounded-full border border-white/12 bg-white/[0.06] px-2.5 py-1 text-[11px] text-white/75 transition hover:bg-white/12 hover:text-white"
            >
              多选
            </button>
          ) : null}
          <span className="font-mono text-[11px] text-white/35">{tracks.length} 首</span>
        </div>
      </div>

      {selectionMode ? (
        <div className="space-y-2.5 border-b border-white/[0.08] bg-white/[0.04] px-4 py-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={toggleSelectAll}
                className="rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-medium text-white/90 transition hover:bg-white/15"
              >
                {selectedIds.size >= tracks.length ? "取消全选" : "全选"}
              </button>
              <span className="text-xs text-white/70 tabular-nums">
                已选 {selectedTracks.length} / {tracks.length} 首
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
              disabled={!selectedTracks.length}
              onClick={() => {
                if (selectedTracks[0]) playTrack(selectedTracks[0]);
                exitSelectionMode();
              }}
              className="inline-flex items-center gap-1.5 rounded-full accent-bg px-3.5 py-1.5 text-xs font-semibold text-white transition hover:brightness-110 disabled:opacity-40"
            >
              <PlayIcon className="h-3.5 w-3.5" />
              <span>播放</span>
            </button>
            <button
              type="button"
              disabled={!selectedTracks.length}
              onClick={() => {
                handleDeleteTrackIds(selectedTracks.map((item) => item.id));
                exitSelectionMode();
              }}
              className="inline-flex items-center gap-1.5 rounded-full border border-rose-400/25 bg-rose-500/15 px-3.5 py-1.5 text-xs font-medium text-rose-200 transition hover:bg-rose-500/25 disabled:opacity-40"
            >
              <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" />
              </svg>
              <span>{collection === "history" ? "删除记录" : "移除"}</span>
            </button>
            <button
              type="button"
              disabled={!selectedTracks.length}
              onClick={() => setPlaylistModalTracks(selectedTracks)}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.08] px-3.5 py-1.5 text-xs font-medium text-white/90 transition hover:bg-white/[0.14] disabled:opacity-40"
            >
              <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <path d="M12 5v14M5 12h14" />
              </svg>
              <span>加歌单</span>
            </button>
            <button
              type="button"
              disabled={!selectedTracks.length || Boolean(batchDownloading)}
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
      ) : null}

      {collection === "lists" ? (
        <div className="flex flex-col gap-3 border-b border-white/[0.08] px-4 py-3.5">
          <form
            className="flex w-full items-center gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              if (!newListName.trim()) return;
              dispatch({ type: "createList", name: newListName });
              setNewListName("");
            }}
          >
            <input
              value={newListName}
              onChange={(event) => setNewListName(event.target.value)}
              placeholder="输入新歌单名称…"
              aria-label="新建歌单"
              className="min-w-0 flex-1 rounded-full border border-white/12 bg-white/[0.06] px-3.5 py-2 text-xs text-white outline-none placeholder:text-white/35 focus:border-white/25"
            />
            <button
              type="submit"
              className="shrink-0 rounded-full bg-white px-4 py-2 text-xs font-medium text-[#0b0b0f] transition hover:opacity-90 active:scale-95"
            >
              新建歌单
            </button>
          </form>
          {state.customLists.length ? (
            <div className="flex flex-wrap items-center gap-2">
              {state.customLists.map((list) => (
                <div key={list.id} className="inline-flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setActiveListId(list.id)}
                    className={`rounded-full border px-3 py-1.5 text-xs transition ${
                      activeListId === list.id
                        ? "border-[var(--accent-dynamic)] bg-[var(--accent-dynamic)]/12 accent-text"
                        : "border-white/10 text-white/60 hover:bg-white/10 hover:text-white"
                    }`}
                  >
                    {list.name} · {list.trackIds.length}
                  </button>
                  {activeListId === list.id ? (
                    <button
                      type="button"
                      title="删除该歌单"
                      aria-label={`删除歌单 ${list.name}`}
                      onClick={() => {
                        dispatch({ type: "removeList", id: list.id });
                        dispatch({ type: "showToast", message: `已删除歌单「${list.name}」` });
                      }}
                      className="rounded-full p-1 text-white/40 transition hover:bg-rose-500/20 hover:text-rose-200"
                    >
                      <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                        <path d="M18 6 6 18M6 6l12 12" />
                      </svg>
                    </button>
                  ) : null}
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="divide-y divide-white/[0.06]">
        {tracks.length ? (
          tracks.map((track) => {
            const favorite = state.favorites.includes(track.id);
            const isCurrent = currentTrack?.id === track.id;
            const isSelected = selectedIds.has(track.id);
            return (
              <div
                key={track.id}
                role="button"
                tabIndex={0}
                onPointerDown={(event) => handlePointerDownRow(event, track.id)}
                onPointerMove={handlePointerMoveRow}
                onPointerUp={clearLongPress}
                onPointerCancel={clearLongPress}
                onContextMenu={(event) => {
                  event.preventDefault();
                  setSelectionMode(true);
                  setSelectedIds((prev) => new Set(prev).add(track.id));
                }}
                onClick={() => {
                  if (longPressTriggeredRef.current) {
                    longPressTriggeredRef.current = false;
                    return;
                  }
                  if (selectionMode) {
                    toggleSelected(track.id);
                    return;
                  }
                  playTrack(track);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    if (selectionMode) toggleSelected(track.id);
                    else playTrack(track);
                  }
                }}
                className={`group flex cursor-pointer select-none items-center gap-3 px-4 py-3 transition ${
                  isSelected
                    ? "bg-white/[0.1]"
                    : isCurrent
                      ? "bg-white/[0.06]"
                      : "hover:bg-white/[0.05]"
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
                ) : null}

                <span
                  className="relative flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-white/10 font-mono text-[10px] text-white/75"
                  style={{ background: track.cover || "linear-gradient(135deg, #fa586a, #312e81)" }}
                >
                  {track.imageUrl ? (
                    <img
                      src={track.imageUrl}
                      alt=""
                      className="h-full w-full object-cover"
                      onError={(event) => {
                        event.currentTarget.style.display = "none";
                      }}
                    />
                  ) : (
                    track.title.slice(0, 1)
                  )}
                  {!selectionMode ? (
                    <span
                      className={`absolute inset-0 flex items-center justify-center bg-black/40 text-white transition ${
                        isCurrent ? "opacity-100" : "opacity-0 group-hover:opacity-100"
                      }`}
                    >
                      {isCurrent && state.isPlaying ? (
                        <PauseIcon className="h-3.5 w-3.5" />
                      ) : (
                        <PlayIcon className="ml-0.5 h-3.5 w-3.5" />
                      )}
                    </span>
                  ) : null}
                </span>

                <span className="min-w-0 flex-1">
                  <span className={`flex items-center gap-1.5 text-sm ${isCurrent ? "font-medium accent-text" : "text-white/90"}`}>
                    <span className="truncate">{track.title}</span>
                    {collection === "downloads" && downloadRecordById.get(track.id)?.quality ? (
                      <span className="shrink-0 rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] uppercase text-emerald-300">
                        {downloadRecordById.get(track.id)?.quality}
                      </span>
                    ) : null}
                  </span>
                  <span className="mt-0.5 block truncate text-xs text-white/45">
                    {track.artist}
                    {collection === "downloads" && downloadRecordById.get(track.id)
                      ? ` · ${formatDownloadedAt(downloadRecordById.get(track.id)!.downloadedAt)} · ${downloadRecordById.get(track.id)!.fileName}`
                      : track.album
                        ? ` · ${track.album}`
                        : ""}
                  </span>
                </span>

                {!selectionMode ? (
                  <span className="flex shrink-0 items-center gap-0.5">
                    <button
                      type="button"
                      aria-label={favorite ? "取消我喜欢" : "加入我喜欢"}
                      onClick={(event) => {
                        event.stopPropagation();
                        dispatch({ type: "toggleFavorite", trackId: track.id });
                      }}
                      className={`flex h-8 w-8 items-center justify-center rounded-full transition hover:bg-white/10 ${
                        favorite ? "accent-text" : "text-white/45 hover:text-white"
                      }`}
                    >
                      <HeartIcon
                        className="h-4 w-4"
                        fill={favorite ? "var(--accent-dynamic)" : "none"}
                        stroke={favorite ? "var(--accent-dynamic)" : "currentColor"}
                      />
                    </button>
                    <button
                      type="button"
                      title="下载歌曲"
                      aria-label={`下载 ${track.title}`}
                      onClick={(event) => {
                        event.stopPropagation();
                        void handleDownloadSingle(track);
                      }}
                      className={`flex h-8 w-8 items-center justify-center rounded-full text-white/45 transition hover:bg-white/10 hover:text-white ${
                        downloadingId === track.id ? "animate-pulse accent-text" : ""
                      }`}
                    >
                      <DownloadIcon className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      title={collection === "history" ? "删除该记录" : "从列表移除"}
                      aria-label={`移除 ${track.title}`}
                      onClick={(event) => {
                        event.stopPropagation();
                        handleDeleteTrackIds([track.id]);
                      }}
                      className="flex h-8 w-8 items-center justify-center rounded-full text-white/40 transition hover:bg-rose-500/15 hover:text-rose-200"
                    >
                      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" />
                      </svg>
                    </button>
                  </span>
                ) : null}
              </div>
            );
          })
        ) : (
          <div className="px-4 py-8 text-center text-xs text-white/40">
            {collection === "history"
              ? "播放过的歌曲会出现在这里"
              : collection === "favorites"
                ? "点击爱心收藏歌曲，长按可多选管理"
                : collection === "downloads"
                  ? "下载过的歌曲会记录在这里，已下载与已缓存的曲目支持离线秒播"
                  : "创建列表后把歌曲加入其中"}
          </div>
        )}
      </div>

      {collection === "lists" && activeListId ? (
        <div className="border-t border-white/[0.08] px-4 py-3">
          <button
            type="button"
            disabled={!currentTrack}
            onClick={() =>
              dispatch({
                type: "addTrackToList",
                listId: activeListId,
                trackId: currentTrack.id,
              })
            }
            className="w-full rounded-lg border border-white/10 bg-white/[0.06] py-2 text-xs text-white/70 transition hover:bg-white/10 hover:text-white disabled:opacity-40"
          >
            将当前歌曲加入此列表
          </button>
        </div>
      ) : null}

      {playlistModalTracks ? (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-4 backdrop-blur-sm sm:items-center"
          onClick={() => setPlaylistModalTracks(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-white/12 bg-[#18181f]/95 p-5 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-white">
                添加到歌单（{playlistModalTracks.length} 首）
              </h3>
              <button
                type="button"
                onClick={() => setPlaylistModalTracks(null)}
                className="rounded-full px-2.5 py-1 text-xs text-white/55 hover:bg-white/10 hover:text-white"
              >
                关闭
              </button>
            </div>
            <div className="mt-4 flex gap-2">
              <input
                type="text"
                value={modalListName}
                onChange={(event) => setModalListName(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") handleCreateListFromModal();
                }}
                placeholder="输入新歌单名称…"
                className="min-w-0 flex-1 rounded-xl border border-white/12 bg-white/[0.06] px-3 py-2 text-sm text-white outline-none placeholder:text-white/35 focus:border-white/30"
              />
              <button
                type="button"
                onClick={handleCreateListFromModal}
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
                    onClick={() => handleAddTracksToList(list.id, list.name)}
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
    </Panel>
  );
}
