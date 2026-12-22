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

  if (!toast?.message) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-[152px] left-1/2 z-50 max-w-[86vw] -translate-x-1/2 rounded-full border border-white/15 bg-[#1c1c22]/95 px-4 py-2 text-center text-xs text-white shadow-xl backdrop-blur-xl transition-opacity md:bottom-auto md:top-6"
    >
      {toast.message}
    </div>
  );
}
