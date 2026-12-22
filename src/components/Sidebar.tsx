import { usePlayer } from "../state/player";
import { FlowIcon, HomeIcon, LibraryIcon, ListIcon, SearchIcon, SettingsIcon } from "./Icons";
import type { View } from "../types";

const navItems: Array<{ view: View; label: string; icon: typeof FlowIcon }> = [
  { view: "home", label: "主页", icon: HomeIcon },
  { view: "flow", label: "正在播放", icon: FlowIcon },
  { view: "library", label: "在线曲库", icon: LibraryIcon },
  { view: "platforms", label: "音源平台", icon: LibraryIcon },
  { view: "list", label: "本地曲库", icon: ListIcon },
  { view: "settings", label: "设置", icon: SettingsIcon },
];

export function Sidebar() {
  const { state, dispatch } = usePlayer();

  return (
    <aside className="z-30 flex h-full w-14 shrink-0 flex-col items-center justify-between border-r border-white/[0.08] bg-[rgba(18,18,22,0.72)] py-5 backdrop-blur-2xl md:w-[240px] md:items-stretch md:px-4">
      <div className="flex w-full flex-col gap-6">
        <div className="flex items-center gap-3 md:px-2">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center" title="墨声 Mosheng · 本地优先">
            <div className="flex h-5 w-5 items-center justify-center rounded-full border-2 accent-border">
              <div className="h-1.5 w-1.5 rounded-full accent-bg" />
            </div>
          </div>
          <span className="hidden truncate text-sm font-semibold text-white md:block">墨声 Mosheng</span>
        </div>
        <button
          type="button"
          onClick={() => {
            dispatch({ type: "setView", view: "home" });
            window.setTimeout(() => window.dispatchEvent(new Event("mosheng:focus-search")), 0);
          }}
          className="hidden h-10 w-full items-center gap-3 rounded-lg border border-white/10 bg-white/[0.07] px-3 text-left text-sm text-white/70 transition hover:bg-white/[0.12] hover:text-white md:flex"
        >
          <SearchIcon className="h-4 w-4" />
          <span>搜索</span>
          <span className="ml-auto font-mono text-[10px] text-white/30">⌘K</span>
        </button>
        <nav className="flex flex-col gap-1" aria-label="主导航">
          {navItems.map(({ view, label, icon: Icon }) => {
            const active = state.view === view;
            return (
              <button
                key={view}
                type="button"
                title={label}
                aria-label={label}
                aria-current={active ? "page" : undefined}
                onClick={() => dispatch({ type: "setView", view })}
                className={`relative flex h-10 w-10 items-center justify-center rounded-lg transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#fa586a] md:w-full md:justify-start md:gap-3 md:px-3 ${
                  active ? "text-white" : "text-white/45 hover:bg-white/[0.07] hover:text-white/90"
                }`}
              >
                <span
                  className={`absolute -left-2 h-5 w-1 rounded-r-full accent-bg transition-opacity md:-left-4 ${
                    active ? "opacity-100" : "opacity-0"
                  }`}
                />
                <Icon className="h-5 w-5" />
                <span className="hidden text-sm md:block">{label}</span>
              </button>
            );
          })}
        </nav>
      </div>
      <div className="flex w-full items-center gap-3 md:px-2" title="当前动态封面色">
        <span className="h-8 w-8 shrink-0 rounded-full border border-white/10 bg-white/[0.07]" />
        <span className="hidden min-w-0 flex-1 truncate text-xs text-white/45 md:block">本地优先 · 无云端</span>
        <span className="h-3 w-3 shrink-0 rounded-full accent-bg ring-2 ring-white/10" />
      </div>
    </aside>
  );
}
