import { useEffect, useMemo, useState } from "react";
import { addTrack, TRACKS } from "../data/tracks";
import { SearchKernel, type SearchResult } from "../lib/searchKernel";
import { remoteResultToTrack } from "../lib/remoteTrack";
import type { Track } from "../types";
import { usePlayer } from "../state/player";

export function GlobalSearch() {
  const { state, dispatch } = usePlayer();
  const [focused, setFocused] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [remoteResults, setRemoteResults] = useState<SearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const searchKernel = useMemo(() => new SearchKernel(), []);
  const query = state.query.trim().toLowerCase();

  const localResults = useMemo(() => {
    if (!query) return [];
    return TRACKS.filter((track) =>
      [track.title, track.artist, track.album].some((value) =>
        value.toLowerCase().includes(query),
      ),
    );
  }, [query, state.currentIndex, state.query]);

  const remoteTracks = useMemo(
    () => remoteResults.map(remoteResultToTrack),
    [remoteResults],
  );

  const results = useMemo(() => {
    const seen = new Set(localResults.map((track) => track.id));
    return [...localResults, ...remoteTracks.filter((track) => !seen.has(track.id))];
  }, [localResults, remoteTracks]);

  const showResults = focused && state.query.trim().length > 0;

  useEffect(() => {
    setActiveIndex(0);
  }, [state.query, results.length]);

  useEffect(() => {
    const value = state.query.trim();
    if (!focused || !value) {
      if (!value) {
        setRemoteResults([]);
        setSearchError(null);
      }
      setSearching(false);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setSearching(true);
      setSearchError(null);
      try {
        const remote = await searchKernel.search(value, controller.signal);
        if (!controller.signal.aborted) setRemoteResults(remote);
      } catch (error) {
        if (!controller.signal.aborted) {
          setSearchError(error instanceof Error ? error.message : "搜索失败");
        }
      } finally {
        if (!controller.signal.aborted) setSearching(false);
      }
    }, 250);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [focused, state.query, searchKernel]);

  useEffect(() => {
    function focusSearch() {
      setFocused(true);
      document.querySelector<HTMLInputElement>(".global-search input")?.focus();
    }
    window.addEventListener("mosheng:focus-search", focusSearch);
    return () => window.removeEventListener("mosheng:focus-search", focusSearch);
  }, []);

  function selectTrack(track: Track) {
    let index = TRACKS.findIndex((item) => item.id === track.id);
    if (index < 0) index = addTrack(track);
    dispatch({ type: "selectTrack", index });
    dispatch({ type: "setView", view: "flow" });
    dispatch({ type: "setQuery", query: "" });
    setFocused(false);
  }

  function openArtist(artist: string) {
    dispatch({ type: "setArtist", artist });
    dispatch({ type: "setQuery", query: artist });
    dispatch({ type: "setView", view: "artist" });
    setFocused(false);
  }

  function submitSearch() {
    if (!state.query.trim()) return;
    if (state.activePlatform === "local") {
      dispatch({ type: "setActivePlatform", platform: "wy" });
    }
    dispatch({ type: "setView", view: "library" });
    setFocused(false);
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      event.currentTarget.focus();
      return;
    }
    if (event.key === "Escape") {
      dispatch({ type: "setQuery", query: "" });
      setFocused(false);
      event.currentTarget.blur();
      return;
    }
    if (event.key === "ArrowDown" && results.length) {
      event.preventDefault();
      setActiveIndex((current) => (current + 1) % results.length);
      return;
    }
    if (event.key === "ArrowUp" && results.length) {
      event.preventDefault();
      setActiveIndex((current) => (current - 1 + results.length) % results.length);
      return;
    }
    if (event.key === "Enter") {
      if (showResults && results[activeIndex] && !event.shiftKey) {
        event.preventDefault();
        selectTrack(results[activeIndex]);
        event.currentTarget.blur();
        return;
      }
      if (state.query.trim()) {
        submitSearch();
        event.currentTarget.blur();
      }
    }
  }

  return (
    <div
      className="global-search"
      onFocus={() => setFocused(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setFocused(false);
        }
      }}
    >
      <div className="global-search-field">
        <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0 text-white/45" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-4-4" />
        </svg>
        <input
          type="search"
          value={state.query}
          onChange={(event) => dispatch({ type: "setQuery", query: event.target.value })}
          onKeyDown={handleKeyDown}
          placeholder="搜索歌曲、歌手或专辑"
          aria-label="全局搜索歌曲、歌手或专辑"
          aria-activedescendant={showResults && results[activeIndex] ? `search-result-${results[activeIndex].id}` : undefined}
          className="min-w-0 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-white/40"
        />
        {state.query ? (
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              aria-label="清空搜索"
              onClick={() => dispatch({ type: "setQuery", query: "" })}
              className="rounded-full p-1 text-white/45 transition hover:bg-white/10 hover:text-white"
            >
              <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="m6 6 12 12M18 6 6 18" />
              </svg>
            </button>
            <button
              type="button"
              aria-label="确认搜索"
              onMouseDown={(event) => event.preventDefault()}
              onClick={submitSearch}
              className="rounded-full accent-bg px-2.5 py-1 text-[11px] font-medium text-white transition hover:brightness-110"
            >
              搜索
            </button>
          </div>
        ) : (
          <span className="hidden font-mono text-[10px] text-white/30 sm:block">⌘ K</span>
        )}
      </div>

      {showResults ? (
        <div className="global-search-results" role="listbox" aria-label="搜索结果">
          <div className="flex items-center justify-between px-3 pb-2 pt-3 text-[11px] text-white/40">
            <span>
              {searching
                ? "正在搜索在线音源..."
                : searchError
                  ? `本地结果 · ${searchError}`
                  : `${results.length} 个结果`}
            </span>
            <button
              type="button"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                dispatch({ type: "setView", view: "library" });
                setFocused(false);
              }}
              className="rounded-full px-2 py-1 text-white/55 transition hover:bg-white/10 hover:text-white"
            >
              查看全部结果 ›
            </button>
          </div>
          {results.length ? (
            results.map((track, resultIndex) => {
              const active = resultIndex === activeIndex;
              return (
                <button
                  key={track.id}
                  id={`search-result-${track.id}`}
                  type="button"
                  role="option"
                  aria-selected={active}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => selectTrack(track)}
                  onMouseEnter={() => setActiveIndex(resultIndex)}
                  className={`flex w-full items-center gap-3 px-3 py-2.5 text-left transition focus-visible:bg-white/[0.1] focus-visible:outline-none ${
                    active ? "bg-white/[0.09]" : "hover:bg-white/[0.08]"
                  }`}
                >
                  <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${track.id === currentTrackId(state.currentIndex) ? "accent-bg" : "bg-white/20"}`} />
                  <span
                    className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-md border border-white/10 bg-gradient-to-br from-rose-500/60 to-indigo-900/70"
                    onClick={(event) => {
                      event.stopPropagation();
                      selectTrack(track);
                    }}
                  >
                    {track.imageUrl ? (
                      <img
                        key={track.imageUrl}
                        src={track.imageUrl}
                        alt=""
                        className="h-full w-full object-cover"
                        onError={(event) => {
                          event.currentTarget.style.display = "none";
                        }}
                      />
                    ) : (
                      <span className="font-mono text-[10px] text-white/70">{track.title.slice(0, 1)}</span>
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className={`block truncate text-sm ${active ? "accent-text" : "text-white/90"}`}>
                      {track.title}
                    </span>
                    <span
                      role="button"
                      tabIndex={0}
                      onClick={(event) => {
                        event.stopPropagation();
                        openArtist(track.artist);
                      }}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          event.stopPropagation();
                          openArtist(track.artist);
                        }
                      }}
                      className="mt-0.5 block max-w-full cursor-pointer truncate text-xs text-white/45 transition hover:text-white"
                    >
                      {track.artist} · {track.album}
                    </span>
                  </span>
                  <span className="shrink-0 font-mono text-[10px] tabular-nums text-white/35">
                    {track.duration}
                  </span>
                </button>
              );
            })
          ) : (
            <div className="px-3 py-6 text-center text-xs text-white/40">
              {searching ? "正在搜索..." : "没有匹配结果"}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}

function currentTrackId(index: number): string {
  return TRACKS[index]?.id ?? "";
}
