import { usePlayer } from "../state/player";
import { FlowIcon, HomeIcon, LibraryIcon, ListIcon, SearchIcon, SettingsIcon } from "./Icons";
import type { View } from "../types";

const desktopNavItems: Array<{ view: View; label: string; icon: typeof FlowIcon }> = [
  { view: "home", label: "主页", icon: HomeIcon },
  { view: "flow", label: "正在播放", icon: FlowIcon },
  { view: "library", label: "在线曲库", icon: LibraryIcon },
  { view: "list", label: "本地曲库", icon: ListIcon },
  { view: "settings", label: "设置", icon: SettingsIcon },
];

const mobileTabItems: Array<{ view: View; label: string; icon: typeof FlowIcon }> = [
  { view: "home", label: "主页", icon: HomeIcon },
  { view: "library", label: "在线", icon: LibraryIcon },
  { view: "flow", label: "播放", icon: FlowIcon },
  { view: "list", label: "本地", icon: ListIcon },
  { view: "settings", label: "设置", icon: SettingsIcon },
];

export function Sidebar() {
  const { state, dispatch } = usePlayer();

  return (
    <>
      <aside
        data-tauri-drag-region
        className="z-30 hidden h-full w-[240px] shrink-0 flex-col justify-between border-r border-white/[0.08] bg-[rgba(18,18,22,0.72)] px-4 pb-5 pt-10 backdrop-blur-2xl md:flex"
      >
        <div className="flex w-full flex-col gap-5">
          <div className="flex items-center gap-3 px-2" data-tauri-drag-region>
            <div className="flex h-8 w-8 shrink-0 items-center justify-center" title="墨声 Mosheng · 本地优先">
              <div className="flex h-5 w-5 items-center justify-center rounded-full border-2 accent-border">
                <div className="h-1.5 w-1.5 rounded-full accent-bg" />
              </div>
            </div>
            <span className="truncate text-sm font-semibold text-white">墨声 Mosheng</span>
          </div>

          <button
            type="button"
            onClick={() => {
              if (!["home", "library", "artist", "list"].includes(state.view)) {
                dispatch({ type: "setView", view: "library" });
              }
              window.setTimeout(() => window.dispatchEvent(new Event("mosheng:focus-search")), 0);
            }}
            className="flex h-9 w-full items-center gap-2.5 rounded-lg border border-white/10 bg-white/[0.07] px-3 text-left text-xs text-white/70 transition hover:bg-white/[0.12] hover:text-white"
          >
            <SearchIcon className="h-4 w-4 shrink-0" />
            <span>搜索</span>
            <span className="ml-auto font-mono text-[10px] text-white/30">⌘K</span>
          </button>

          <nav className="flex flex-col gap-1" aria-label="主导航">
            {desktopNavItems.map(({ view, label, icon: Icon }) => {
              const active = state.view === view || (view === "library" && state.view === "platforms");
              return (
                <button
                  key={view}
                  type="button"
                  title={label}
                  aria-label={label}
                  aria-current={active ? "page" : undefined}
                  onClick={() => dispatch({ type: "setView", view })}
                  className={`relative flex h-10 w-full items-center justify-start gap-3 rounded-lg px-3 transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#fa586a] ${
                    active
                      ? "bg-white/[0.1] font-medium text-white"
                      : "text-white/55 hover:bg-white/[0.06] hover:text-white/90"
                  }`}
                >
                  <Icon className={`h-[18px] w-[18px] shrink-0 ${active ? "accent-text" : ""}`} />
                  <span className="text-sm">{label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="flex w-full items-center gap-3 px-2" title="当前动态封面色">
          <span className="h-2.5 w-2.5 shrink-0 rounded-full accent-bg ring-2 ring-white/10" />
          <span className="min-w-0 flex-1 truncate text-xs text-white/45">本地优先 · 墨声</span>
        </div>
      </aside>

      {state.view !== "flow" ? (
        <nav className="mobile-tab-bar md:hidden" aria-label="底部导航">
          {mobileTabItems.map(({ view, label, icon: Icon }) => {
            const active = state.view === view || (view === "library" && state.view === "platforms");
            return (
              <button
                key={view}
                type="button"
                aria-current={active ? "page" : undefined}
                onClick={() => dispatch({ type: "setView", view })}
                className={`flex min-h-[44px] flex-1 flex-col items-center justify-center gap-0.5 py-1.5 text-[10px] transition active:scale-95 ${
                  active ? "accent-text font-medium" : "text-white/50 hover:text-white/80"
                }`}
              >
                <Icon className="h-5 w-5" />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>
      ) : null}
    </>
  );
}
