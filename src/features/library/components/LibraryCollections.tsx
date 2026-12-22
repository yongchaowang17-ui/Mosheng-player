import { useState } from "react";
import { TRACKS } from "../../../data/tracks";
import { usePlayer } from "../../../state/player";
import { HeartIcon, NextIcon, PauseIcon, PlayIcon, QueueIcon } from "../../../components/Icons";
import { Panel } from "../../../components/common/Panel";

type Collection = "history" | "favorites" | "lists";

const TABS: Array<{ id: Collection; label: string }> = [
  { id: "history", label: "播放记录" },
  { id: "favorites", label: "我喜欢" },
  { id: "lists", label: "自定义列表" },
];

export function LibraryCollections() {
  const { state, dispatch } = usePlayer();
  const [collection, setCollection] = useState<Collection>("history");
  const [activeListId, setActiveListId] = useState<string | null>(state.customLists[0]?.id ?? null);
  const [newListName, setNewListName] = useState("");

  const ids =
    collection === "history"
      ? state.playHistory
      : collection === "favorites"
        ? state.favorites
        : state.customLists.find((list) => list.id === activeListId)?.trackIds ?? [];
  const tracks = ids
    .map((id) => TRACKS.find((track) => track.id === id))
    .filter((track): track is (typeof TRACKS)[number] => Boolean(track));
  const currentTrack = TRACKS[state.currentIndex];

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
        <span className="ml-auto font-mono text-[10px] text-white/30">{tracks.length} ITEMS</span>
      </div>

      {collection === "lists" ? (
        <div className="flex flex-wrap items-center gap-2 border-b border-white/[0.08] px-4 py-3">
          {state.customLists.map((list) => (
            <button
              key={list.id}
              type="button"
              onClick={() => setActiveListId(list.id)}
              className={`rounded-full border px-3 py-1.5 text-xs transition ${
                activeListId === list.id
                  ? "border-[var(--accent-dynamic)] bg-[var(--accent-dynamic)]/10 accent-text"
                  : "border-white/10 text-white/55 hover:bg-white/10 hover:text-white"
              }`}
            >
              {list.name} · {list.trackIds.length}
            </button>
          ))}
          <form
            className="ml-auto flex gap-2"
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
              placeholder="新建列表"
              aria-label="新建自定义列表"
              className="w-28 rounded-full border border-white/10 bg-white/[0.06] px-3 py-1.5 text-xs text-white outline-none placeholder:text-white/35"
            />
            <button type="submit" className="rounded-full bg-white px-3 py-1.5 text-xs font-medium text-[#0b0b0f]">
              创建
            </button>
          </form>
        </div>
      ) : null}

      <div className="divide-y divide-white/[0.06]">
        {tracks.length ? (
          tracks.map((track) => {
            const favorite = state.favorites.includes(track.id);
            const inActiveList =
              collection === "lists" &&
              Boolean(state.customLists.find((list) => list.id === activeListId)?.trackIds.includes(track.id));
            return (
              <div key={track.id} className="flex items-center gap-3 px-4 py-3">
                <button
                  type="button"
                  aria-label={`播放 ${track.title}`}
                  onClick={() => {
                    const index = TRACKS.findIndex((item) => item.id === track.id);
                    dispatch({ type: "selectTrack", index });
                    dispatch({ type: "setView", view: "flow" });
                  }}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/10 text-white transition hover:bg-white/20"
                >
                  <PlayIcon className="h-3.5 w-3.5" />
                </button>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm text-white/90">{track.title}</span>
                  <span className="mt-0.5 block truncate text-xs text-white/45">{track.artist} · {track.album}</span>
                </span>
                <button
                  type="button"
                  aria-label={favorite ? "取消我喜欢" : "加入我喜欢"}
                  onClick={() => dispatch({ type: "toggleFavorite", trackId: track.id })}
                  className={`rounded-full p-2 transition hover:bg-white/10 ${favorite ? "accent-text" : "text-white/45"}`}
                >
                  <HeartIcon className="h-4 w-4" fill={favorite ? "var(--accent-dynamic)" : "none"} />
                </button>
                {collection === "lists" && activeListId ? (
                  <button
                    type="button"
                    onClick={() =>
                      dispatch({
                        type: inActiveList ? "removeTrackFromList" : "addTrackToList",
                        listId: activeListId,
                        trackId: track.id,
                      })
                    }
                    className="rounded-full p-2 text-white/45 transition hover:bg-white/10 hover:text-white"
                    title={inActiveList ? "从列表移除" : "加入列表"}
                  >
                    <QueueIcon className="h-4 w-4" />
                  </button>
                ) : null}
              </div>
            );
          })
        ) : (
          <div className="px-4 py-8 text-center text-xs text-white/40">
            {collection === "history"
              ? "播放过的歌曲会出现在这里"
              : collection === "favorites"
                ? "点击爱心收藏歌曲"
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
    </Panel>
  );
}
