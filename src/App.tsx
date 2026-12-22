import { useEffect } from "react";
import { EqualizerPanel, FlowView, FloatingPlayer, QueueDrawer, WorkDetailView } from "./features/player";
import { GlobalSearch } from "./components/GlobalSearch";
import { HomeView } from "./features/home";
import { ArtistView, ListView, OnlineLibraryView, PlatformSwitcherView } from "./features/library";
import { SettingsView } from "./features/settings";
import { Sidebar } from "./components/Sidebar";
import { Toast } from "./components/Toast";
import { clampTrackColor } from "./lib/color";
import { PlayerProvider, usePlayer } from "./state/player";

function MoshengApp() {
  const { state, dispatch, currentTrack } = usePlayer();
  const showSearch = ["home", "library", "artist", "list"].includes(state.view);
  const showTopTabs = !["flow", "detail"].includes(state.view);

  useEffect(() => {
    document.documentElement.style.setProperty(
      "--accent-dynamic",
      clampTrackColor(currentTrack.rawHsl),
    );
  }, [currentTrack.rawHsl]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") dispatch({ type: "toggleQueue", open: false });
      if (event.key === " " && !(event.target instanceof HTMLInputElement)) {
        event.preventDefault();
        dispatch({ type: "togglePlay" });
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        window.dispatchEvent(new Event("mosheng:focus-search"));
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [dispatch]);

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[var(--bg-base)] text-[var(--text-primary)]">
      <Sidebar />
      <main className="relative h-full min-w-0 flex-1 overflow-hidden">
        {showSearch ? <GlobalSearch /> : null}
        {showTopTabs ? (
          <div className="top-tabs" aria-label="主导航标签">
            {[
              { view: "home", label: "资料库" },
              { view: "library", label: "在线曲库" },
              { view: "settings", label: "设置" },
            ].map((tab) => (
              <button
                key={tab.view}
                type="button"
                onClick={() => dispatch({ type: "setView", view: tab.view as typeof state.view })}
                className={`rounded-full px-3 py-1.5 text-xs transition ${
                  state.view === tab.view
                    ? "bg-white/15 text-white"
                    : "text-white/45 hover:bg-white/10 hover:text-white"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        ) : null}
        <div key={state.view} className="view-transition h-full">
          {state.view === "home" ? <HomeView /> : null}
          {state.view === "flow" ? <FlowView /> : null}
          {state.view === "detail" ? <WorkDetailView /> : null}
          {state.view === "artist" ? <ArtistView /> : null}
          {state.view === "library" ? <OnlineLibraryView /> : null}
          {state.view === "platforms" ? <PlatformSwitcherView /> : null}
          {state.view === "list" ? <ListView /> : null}
          {state.view === "settings" ? <SettingsView /> : null}
        </div>
      </main>
      <FloatingPlayer visible={state.view !== "flow"} />
      <EqualizerPanel />
      <QueueDrawer />
      <Toast />
    </div>
  );
}

export default function App() {
  return (
    <PlayerProvider>
      <MoshengApp />
    </PlayerProvider>
  );
}
