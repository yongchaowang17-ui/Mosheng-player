import { useEffect } from "react";
import { usePlayer } from "../state/player";

export function Toast() {
  const { state, dispatch } = usePlayer();
  const toast = state.toast;

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => dispatch({ type: "hideToast" }), 1800);
    return () => window.clearTimeout(timer);
  }, [toast, dispatch]);

  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed left-1/2 top-6 z-50 -translate-x-1/2 rounded-full border border-white/15 bg-[#1c1c22]/95 px-4 py-2 text-xs text-white shadow-xl backdrop-blur-xl transition-opacity ${
        toast ? "opacity-100" : "pointer-events-none opacity-0"
      }`}
    >
      {toast?.message}
    </div>
  );
}
