import { useEffect, useState } from "react";

export type ListeningStats = {
  totalSeconds: number;
  totalPlays: number;
};

const STATS_KEY = "mosheng.listening.stats.v1";

export function loadListeningStats(): ListeningStats {
  try {
    const raw = window.localStorage.getItem(STATS_KEY);
    if (!raw) return { totalSeconds: 0, totalPlays: 0 };
    const parsed = JSON.parse(raw) as Partial<ListeningStats>;
    return {
      totalSeconds:
        typeof parsed.totalSeconds === "number" && Number.isFinite(parsed.totalSeconds) && parsed.totalSeconds >= 0
          ? Math.floor(parsed.totalSeconds)
          : 0,
      totalPlays:
        typeof parsed.totalPlays === "number" && Number.isFinite(parsed.totalPlays) && parsed.totalPlays >= 0
          ? Math.floor(parsed.totalPlays)
          : 0,
    };
  } catch {
    return { totalSeconds: 0, totalPlays: 0 };
  }
}

function saveListeningStats(stats: ListeningStats): void {
  try {
    window.localStorage.setItem(STATS_KEY, JSON.stringify(stats));
  } catch {
    // ignore storage errors
  }
  window.dispatchEvent(new CustomEvent<ListeningStats>("mosheng:stats-change", { detail: stats }));
}

export function addListeningSeconds(deltaSeconds: number): void {
  if (!Number.isFinite(deltaSeconds) || deltaSeconds <= 0) return;
  const current = loadListeningStats();
  saveListeningStats({
    ...current,
    totalSeconds: current.totalSeconds + Math.floor(deltaSeconds),
  });
}

export function incrementListeningPlays(): void {
  const current = loadListeningStats();
  saveListeningStats({
    ...current,
    totalPlays: current.totalPlays + 1,
  });
}

export function formatListeningDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  if (safe < 60) return `${safe} 秒`;
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  if (hours > 0) {
    return minutes > 0 ? `${hours} 小时 ${minutes} 分钟` : `${hours} 小时`;
  }
  return `${minutes} 分钟`;
}

export function useListeningStats(): ListeningStats {
  const [stats, setStats] = useState<ListeningStats>(loadListeningStats);

  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<ListeningStats>).detail;
      setStats(detail ?? loadListeningStats());
    };
    window.addEventListener("mosheng:stats-change", handler);
    return () => window.removeEventListener("mosheng:stats-change", handler);
  }, []);

  return stats;
}
