import { getAppIconSrc, useAppearance } from "../lib/appearance";
import { usePlayer } from "../state/player";
import { FlowIcon, HomeIcon, LibraryIcon, ListIcon, SearchIcon, SettingsIcon, UserIcon } from "./Icons";
import type { View } from "../types";

const discoverItems: Array<{ view: View; label: string; icon: typeof FlowIcon }> = [
  { view: "home", label: "主页", icon: HomeIcon },
  { view: "library", label: "在线曲库", icon: LibraryIcon },
  { view: "platforms", label: "音源平台", icon: LibraryIcon },
];

const libraryItems: Array<{ view: View; label: string; icon: typeof FlowIcon }> = [
  { view: "flow", label: "正在播放", icon: FlowIcon },
  { view: "list", label: "本地曲库", icon: ListIcon },
];

const mobileTabItems: Array<{ view: View; label: string; icon: typeof FlowIcon }> = [
  { view: "home", label: "主页", icon: HomeIcon },
  { view: "library", label: "在线", icon: LibraryIcon },
  { view: "flow", label: "播放", icon: FlowIcon },
  { view: "list", label: "本地", icon: ListIcon },
  { view: "profile", label: "我的", icon: UserIcon },
];

export function Sidebar() {
  const { state, dispatch } = usePlayer();
  const appearance = useAppearance();
  const appIcon = getAppIconSrc(appearance.appIcon);

  function renderNavButton({ view, label, icon: Icon }: { view: View; label: string; icon: typeof FlowIcon }) {
    const active = state.view === view;
    return (
      <button
        key={view}
        type="button"
        title={label}
        aria-label={label}
        aria-current={active ? "page" : undefined}
        onClick={() => dispatch({ type: "setView", view })}
        className={`relative flex h-9 w-full items-center justify-start gap-2.5 rounded-lg px-2.5 text-[13px] transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#fa586a] ${
          active
            ? "sidebar-nav-active font-medium text-white"
            : "text-white/65 hover:bg-white/[0.07] hover:text-white"
        }`}
      >
        <Icon className={`h-[17px] w-[17px] shrink-0 ${active ? "accent-text" : "text-white/50"}`} />
        <span>{label}</span>
      </button>
    );
  }

  return (
    <>
      <aside
        data-tauri-drag-region
        className="desktop-sidebar z-30 hidden h-full w-[240px] shrink-0 flex-col justify-between border-r border-white/[0.09] px-3.5 pb-4 pt-11 backdrop-blur-2xl md:flex"
      >
        <div className="flex w-full flex-col gap-5">
          <div className="flex items-center gap-2.5 px-2" data-tauri-drag-region>
            <img
              src={appIcon}
              alt=""
              className="h-7 w-7 shrink-0 rounded-lg border border-white/10 object-cover shadow-md"
            />
            <div className="min-w-0">
              <div className="truncate text-[13px] font-semibold tracking-tight text-white">墨声</div>
              <div className="truncate text-[10px] text-white/35">Mosheng Music</div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              if (!["home", "library", "artist", "list"].includes(state.view)) {
                dispatch({ type: "setView", view: "library" });
              }
              window.setTimeout(() => window.dispatchEvent(new Event("mosheng:focus-search")), 0);
            }}
            className="flex h-8 w-full items-center gap-2 rounded-lg border border-white/[0.08] bg-white/[0.06] px-2.5 text-left text-xs text-white/55 transition hover:border-white/15 hover:bg-white/[0.1] hover:text-white"
          >
            <SearchIcon className="h-3.5 w-3.5 shrink-0" />
            <span>搜索</span>
            <span className="ml-auto rounded border border-white/10 px-1.5 py-0.5 font-mono text-[9px] text-white/35">
              ⌘K
            </span>
          </button>

          <nav className="flex flex-col gap-4" aria-label="主导航">
            <div>
              <div className="mb-1.5 px-2.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-white/30">
                发现
              </div>
              <div className="flex flex-col gap-0.5">{discoverItems.map(renderNavButton)}</div>
            </div>
            <div>
              <div className="mb-1.5 px-2.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-white/30">
                资料库
              </div>
              <div className="flex flex-col gap-0.5">{libraryItems.map(renderNavButton)}</div>
            </div>
          </nav>
        </div>

        <div className="flex flex-col gap-2 border-t border-white/[0.07] pt-3">
          {renderNavButton({ view: "settings", label: "设置", icon: SettingsIcon })}
        </div>
      </aside>

      {state.view !== "flow" ? <div className="mobile-bottom-scrim md:hidden" aria-hidden="true" /> : null}
      <nav
        className={`mobile-tab-bar md:hidden ${state.view === "flow" ? "mobile-tab-bar-flow" : ""}`}
        aria-label="底部导航"
      >
          {mobileTabItems.map(({ view, label, icon: Icon }) => {
            const active =
              state.view === view ||
              (view === "library" && state.view === "platforms") ||
              (view === "profile" && state.view === "settings");
            return (
              <button
                key={view}
                type="button"
                aria-current={active ? "page" : undefined}
                onClick={() => dispatch({ type: "setView", view })}
                className={`mobile-tab-item flex min-h-[46px] flex-1 flex-col items-center justify-center gap-0.5 rounded-full px-1 py-1 text-[10px] leading-none transition-all duration-200 active:scale-95 ${
                  active ? "mobile-tab-item-active accent-text font-semibold" : "text-white/55 hover:text-white/85"
                }`}
              >
                <Icon className="h-[19px] w-[19px]" />
                <span>{label}</span>
              </button>
            );
          })}
      </nav>
    </>
  );
}
