import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { addTrack, TRACKS } from "../../../data/tracks";
import {
  KugouSearchProvider,
  KuwoSearchProvider,
  MiguSearchProvider,
  NeteaseSearchProvider,
  QqSearchProvider,
  type SearchProvider,
  type SearchResult,
} from "../../../lib/searchKernel";
import { remoteResultToTrack } from "../../../lib/remoteTrack";
import { usePlayer } from "../../../state/player";
import type { SourcePlatform } from "../../../types";

export type Platform = SourcePlatform;

export type LibraryRow =
  | {
      id: string;
      title: string;
      artist: string;
      album: string;
      duration: string;
      source: string;
      track: (typeof TRACKS)[number];
    }
  | {
      id: string;
      title: string;
      artist: string;
      album: string;
      duration: string;
      source: string;
      result: SearchResult;
    };

export const PLATFORMS: Array<{ id: Platform; label: string; detail: string }> = [
  { id: "wy", label: "网易云音乐", detail: "默认在线平台" },
  { id: "kw", label: "酷我音乐", detail: "在线搜索" },
  { id: "kg", label: "酷狗音乐", detail: "在线搜索" },
  { id: "tx", label: "QQ 音乐", detail: "在线搜索" },
  { id: "mg", label: "咪咕音乐", detail: "在线搜索" },
  { id: "local", label: "本地曲库", detail: "已载入曲目" },
];

const PAGE_SIZE = 50;

function createSearchProvider(platform: Platform): SearchProvider {
  switch (platform) {
    case "kw":
      return new KuwoSearchProvider();
    case "kg":
      return new KugouSearchProvider();
    case "tx":
      return new QqSearchProvider();
    case "wy":
      return new NeteaseSearchProvider();
    case "mg":
      return new MiguSearchProvider();
    default:
      return new NeteaseSearchProvider();
  }
}

export function useOnlineLibrary() {
  const { state, dispatch } = usePlayer();
  const platform = state.activePlatform;
  const setPlatform = (next: Platform) => dispatch({ type: "setActivePlatform", platform: next });
  const [remoteResults, setRemoteResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const loadMoreControllerRef = useRef<AbortController | null>(null);
  const query = state.query.trim();

  const localResults = useMemo(() => {
    const normalized = query.toLowerCase();
    if (!normalized) return TRACKS;
    return TRACKS.filter((track) =>
      [track.title, track.artist, track.album].some((value) =>
        value.toLowerCase().includes(normalized),
      ),
    );
  }, [query]);

  useEffect(() => {
    loadMoreControllerRef.current?.abort();
    loadMoreControllerRef.current = null;
    setPage(1);
    setHasMore(false);
    setLoadingMore(false);
    if (platform === "local" || !query) {
      setRemoteResults([]);
      setError(null);
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    const provider = createSearchProvider(platform);
    const timer = window.setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const results = await provider.search(query, controller.signal, 1);
        if (!controller.signal.aborted) {
          setRemoteResults(results);
          setPage(1);
          setHasMore(results.length >= PAGE_SIZE);
        }
      } catch (caught) {
        if (!controller.signal.aborted) {
          setError(caught instanceof Error ? caught.message : "在线搜索失败");
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 250);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [platform, query]);

  const loadMore = useCallback(() => {
    if (
      platform === "local" ||
      !query ||
      loading ||
      loadingMore ||
      !hasMore ||
      page >= 10 ||
      loadMoreControllerRef.current
    ) return;
    const controller = new AbortController();
    loadMoreControllerRef.current = controller;
    const nextPage = page + 1;
    const provider = createSearchProvider(platform);
    setLoadingMore(true);
    setError(null);
    void provider
      .search(query, controller.signal, nextPage)
      .then((results) => {
        if (controller.signal.aborted) return;
        let addedCount = 0;
        setRemoteResults((previous) => {
          const seen = new Set(previous.map((result) => result.id));
          const unique = results.filter((result) => !seen.has(result.id));
          addedCount = unique.length;
          return unique.length ? [...previous, ...unique] : previous;
        });
        setPage(nextPage);
        // 若下一页没有新增去重曲目或达到页数上限，停止继续拉取
        setHasMore(addedCount > 0 && results.length >= PAGE_SIZE && nextPage < 10);
      })
      .catch((caught) => {
        if (!controller.signal.aborted) {
          setError(caught instanceof Error ? caught.message : "加载更多失败");
        }
      })
      .finally(() => {
        if (loadMoreControllerRef.current === controller) {
          loadMoreControllerRef.current = null;
          setLoadingMore(false);
        }
      });
  }, [platform, query, loading, loadingMore, hasMore, page]);

  const visibleRows = useMemo<LibraryRow[]>(
    () =>
      platform === "local"
        ? localResults.map((track) => ({
            id: track.id,
            title: track.title,
            artist: track.artist,
            album: track.album,
            duration: track.duration,
            source: track.source,
            track,
          }))
        : remoteResults.map((result) => ({
            id: result.id,
            title: result.title,
            artist: result.artist,
            album: result.album,
            duration: result.duration,
            source: result.source,
            result,
          })),
    [platform, localResults, remoteResults],
  );

  function resolveRowIndex(row: LibraryRow): number {
    if ("track" in row && row.track) return TRACKS.findIndex((track) => track.id === row.id);
    if ("result" in row && row.result) {
      const track = remoteResultToTrack(row.result);
      const existing = TRACKS.findIndex((item) => item.id === track.id);
      return existing >= 0 ? existing : addTrack(track);
    }
    return -1;
  }

  function playRow(row: LibraryRow) {
    const index = resolveRowIndex(row);
    if (index >= 0) {
      dispatch({ type: "selectTrack", index });
      dispatch({ type: "setView", view: "flow" });
    }
  }

  function openDetail(row: LibraryRow) {
    const index = resolveRowIndex(row);
    if (index >= 0) {
      dispatch({ type: "selectTrack", index });
      dispatch({ type: "setView", view: "flow" });
    }
  }

  function playAll() {
    if (visibleRows[0]) playRow(visibleRows[0]);
  }

  function shuffle() {
    if (visibleRows.length) playRow(visibleRows[Math.floor(Math.random() * visibleRows.length)]);
  }

  return {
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
    playAll,
    shuffle,
  };
}
