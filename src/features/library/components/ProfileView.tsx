import { useState } from "react";
import { HeartIcon, ListIcon, SettingsIcon } from "../../../components/Icons";
import { SectionHeader } from "../../../components/common/SectionHeader";
import { formatListeningDuration, useListeningStats } from "../../../lib/listeningStats";
import { usePlayer } from "../../../state/player";
import { LibraryCollections, type CollectionTab } from "./LibraryCollections";

export function ProfileView() {
  const { state, dispatch } = usePlayer();
  const [activeTab, setActiveTab] = useState<CollectionTab>("favorites");
  const stats = useListeningStats();

  return (
    <section className="h-full overflow-y-auto px-4 pb-44 pt-[calc(var(--safe-top)+18px)] md:px-12 md:pb-28 md:pt-20">
      <div className="mx-auto max-w-4xl">
        <SectionHeader
          eyebrow="My Music"
          title="我的"
          description="累计听歌足迹、收藏歌曲与自建歌单"
          action={
            <button
              type="button"
              aria-label="打开设置"
              onClick={() => dispatch({ type: "setView", view: "settings" })}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.07] px-3.5 py-2 text-xs font-medium text-white/85 backdrop-blur-md transition hover:bg-white/[0.14] hover:text-white active:scale-95"
            >
              <SettingsIcon className="h-4 w-4" />
              <span>设置</span>
            </button>
          }
        />

        <div className="mt-5 grid grid-cols-2 gap-3">
          <div className="rounded-2xl border border-white/[0.09] bg-gradient-to-br from-white/[0.07] to-white/[0.03] p-4">
            <div className="text-[11px] uppercase tracking-[0.12em] text-white/45">累计听歌时长</div>
            <div className="mt-2 truncate text-xl font-bold tabular-nums text-white">
              {formatListeningDuration(stats.totalSeconds)}
            </div>
            <div className="mt-1 text-[11px] text-white/40">仅统计真实播放时长</div>
          </div>
          <div className="rounded-2xl border border-white/[0.09] bg-gradient-to-br from-white/[0.07] to-white/[0.03] p-4">
            <div className="text-[11px] uppercase tracking-[0.12em] text-white/45">累计听歌首数</div>
            <div className="mt-2 truncate text-xl font-bold tabular-nums text-white">
              {stats.totalPlays} <span className="text-xs font-normal text-white/55">首</span>
            </div>
            <div className="mt-1 text-[11px] text-white/40">含在线与本地曲目</div>
          </div>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => setActiveTab("favorites")}
            className={`flex items-center gap-3 rounded-2xl border p-4 text-left transition active:scale-[0.98] ${
              activeTab === "favorites"
                ? "border-[var(--accent-dynamic)]/45 bg-[var(--accent-dynamic)]/12"
                : "border-white/[0.08] bg-white/[0.045] hover:bg-white/[0.08]"
            }`}
          >
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#fa586a]/20 text-[#fa586a]">
              <HeartIcon className="h-5 w-5" fill="currentColor" stroke="currentColor" />
            </div>
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold text-white">我喜欢</div>
              <div className="mt-0.5 text-xs text-white/50">{state.favorites.length} 首歌曲</div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("lists")}
            className={`flex items-center gap-3 rounded-2xl border p-4 text-left transition active:scale-[0.98] ${
              activeTab === "lists"
                ? "border-[var(--accent-dynamic)]/45 bg-[var(--accent-dynamic)]/12"
                : "border-white/[0.08] bg-white/[0.045] hover:bg-white/[0.08]"
            }`}
          >
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/[0.1] text-white/85">
              <ListIcon className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold text-white">我的歌单</div>
              <div className="mt-0.5 text-xs text-white/50">{state.customLists.length} 个歌单</div>
            </div>
          </button>
        </div>

        <LibraryCollections activeTab={activeTab} onTabChange={setActiveTab} />
      </div>
    </section>
  );
}
