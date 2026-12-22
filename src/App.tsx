import { useEffect } from "react";
import { EqualizerPanel, FlowView, FloatingPlayer, QueueDrawer, WorkDetailView } from "./features/player";
import { GlobalSearch } from "./components/GlobalSearch";
import { HomeView } from "./features/home";
import { ArtistView, ListView, OnlineLibraryView, PlatformSwitcherView, ProfileView } from "./features/library";
import { SettingsView } from "./features/settings";
import { Sidebar } from "./components/Sidebar";
import { Toast } from "./components/Toast";
import { applyAppearanceToDocument, loadAppearance, type AppearanceSettings } from "./lib/appearance";
import { audioEngine } from "./lib/audioEngine";
import { clampTrackColor, parseTime } from "./lib/color";
import { PlayerProvider, usePlayer } from "./state/player";
import type { View } from "./types";

const VIEW_SHORTCUTS: Record<string, View> = {
  "1": "home",
  "2": "flow",
  "3": "library",
  "4": "list",
  "5": "settings",
};

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

function MoshengApp() {
  const { state, dispatch, currentTrack } = usePlayer();
  const showSearch = ["home", "library", "artist", "list"].includes(state.view);

  useEffect(() => {
    const trackAccent = clampTrackColor(currentTrack.rawHsl);
    document.documentElement.style.setProperty("--track-accent", trackAccent);
    applyAppearanceToDocument(loadAppearance(), trackAccent);
    const onAppearanceChange = (event: Event) => {
      const detail = (event as CustomEvent<AppearanceSettings>).detail;
      applyAppearanceToDocument(detail ?? loadAppearance(), trackAccent);
    };
    window.addEventListener("mosheng:appearance-change", onAppearanceChange);
    return () => window.removeEventListener("mosheng:appearance-change", onAppearanceChange);
  }, [currentTrack.rawHsl]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      const mod = event.metaKey || event.ctrlKey;
      const key = event.key.toLowerCase();

      if (event.key === "Escape") {
        if (state.queueOpen) {
          dispatch({ type: "toggleQueue", open: false });
        } else if (state.sound.eqOpen) {
          dispatch({ type: "toggleEq" });
        } else if (state.view === "flow") {
          dispatch({ type: "setView", view: state.previousView || "home" });
        }
        return;
      }

      if (mod && (key === "k" || key === "f")) {
        event.preventDefault();
        if (!["home", "library", "artist", "list"].includes(state.view)) {
          dispatch({ type: "setView", view: "library" });
        }
        window.setTimeout(() => window.dispatchEvent(new Event("mosheng:focus-search")), 0);
        return;
      }

      if (mod && event.key === ",") {
        event.preventDefault();
        dispatch({ type: "setView", view: "settings" });
        return;
      }

      if (mod && !event.shiftKey && !event.altKey && VIEW_SHORTCUTS[event.key]) {
        event.preventDefault();
        dispatch({ type: "setView", view: VIEW_SHORTCUTS[event.key] });
        return;
      }

      if (isEditableTarget(event.target)) return;

      if (event.key === " " && !mod) {
        event.preventDefault();
        dispatch({ type: "togglePlay" });
        return;
      }
      if (mod && event.key === "ArrowRight") {
        event.preventDefault();
        dispatch({ type: "nextTrack" });
        return;
      }
      if (mod && event.key === "ArrowLeft") {
        event.preventDefault();
        dispatch({ type: "prevTrack" });
        return;
      }
      if (mod && event.key === "ArrowUp") {
        event.preventDefault();
        dispatch({ type: "setVolume", volume: state.sound.volume + 0.05 });
        return;
      }
      if (mod && event.key === "ArrowDown") {
        event.preventDefault();
        dispatch({ type: "setVolume", volume: state.sound.volume - 0.05 });
        return;
      }
      if (mod && event.shiftKey && key === "m") {
        event.preventDefault();
        dispatch({ type: "toggleMute" });
        return;
      }
      if (mod && !event.shiftKey && key === "l") {
        event.preventDefault();
        dispatch({ type: "toggleLike" });
        dispatch({
          type: "showToast",
          message: state.isLiked ? "已取消喜欢" : "已加入我喜欢的音乐",
        });
        return;
      }
      if (mod && !event.shiftKey && (key === "s" || key === "r")) {
        event.preventDefault();
        dispatch({ type: "cyclePlayMode" });
        return;
      }
      if (mod && !event.shiftKey && key === "u") {
        event.preventDefault();
        dispatch({ type: "toggleQueue" });
        return;
      }
      if (mod && !event.shiftKey && key === "e") {
        event.preventDefault();
        dispatch({ type: "toggleEq" });
        return;
      }

      if (!mod && !event.altKey) {
        if (event.key === "ArrowRight") {
          event.preventDefault();
          const duration = state.audioDuration || parseTime(currentTrack.duration);
          const next = Math.min(duration, state.elapsed + 5);
          audioEngine.seek(next);
          dispatch({ type: "setElapsed", elapsed: next });
        } else if (event.key === "ArrowLeft") {
          event.preventDefault();
          const next = Math.max(0, state.elapsed - 5);
          audioEngine.seek(next);
          dispatch({ type: "setElapsed", elapsed: next });
        } else if (key === "m") {
          event.preventDefault();
          dispatch({ type: "toggleMute" });
        } else if (key === "l") {
          event.preventDefault();
          dispatch({ type: "toggleLike" });
          dispatch({
            type: "showToast",
            message: state.isLiked ? "已取消喜欢" : "已加入我喜欢的音乐",
          });
        }
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    currentTrack.duration,
    dispatch,
    state.audioDuration,
    state.elapsed,
    state.isLiked,
    state.previousView,
    state.queueOpen,
    state.sound.eqOpen,
    state.sound.volume,
    state.view,
  ]);

  return (
    <div className="flex h-[100dvh] w-screen overflow-hidden bg-[var(--bg-base)] text-[var(--text-primary)]">
      <Sidebar />
      <main className="relative h-full min-w-0 flex-1 overflow-hidden">
        <div
          data-tauri-drag-region
          className="pointer-events-auto absolute inset-x-0 top-0 z-20 hidden h-8 md:block"
          aria-hidden="true"
        />
        {showSearch ? <GlobalSearch /> : null}
        <div key={state.view} className="view-transition h-full">
          {state.view === "home" ? <HomeView /> : null}
          {state.view === "flow" ? <FlowView /> : null}
          {state.view === "detail" ? <WorkDetailView /> : null}
          {state.view === "artist" ? <ArtistView /> : null}
          {state.view === "library" ? <OnlineLibraryView /> : null}
          {state.view === "platforms" ? <PlatformSwitcherView /> : null}
          {state.view === "list" ? <ListView /> : null}
          {state.view === "profile" ? <ProfileView /> : null}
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
