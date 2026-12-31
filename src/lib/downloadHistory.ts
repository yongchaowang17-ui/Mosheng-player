import { useEffect, useState } from "react";

export type DownloadRecord = {
  id: string;
  title: string;
  artist: string;
  album: string;
  imageUrl?: string;
  duration?: string;
  quality: string;
  fileName: string;
  filePath?: string;
  downloadedAt: number;
};

const STORAGE_KEY = "mosheng.downloads.v1";
const CHANGE_EVENT = "mosheng:downloads-change";
const MAX_RECORDS = 500;

export function loadDownloadHistory(): DownloadRecord[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is DownloadRecord =>
        Boolean(item) &&
        typeof item === "object" &&
        typeof (item as DownloadRecord).id === "string" &&
        typeof (item as DownloadRecord).title === "string",
    );
  } catch {
    return [];
  }
}

function saveDownloadHistory(records: DownloadRecord[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(records.slice(0, MAX_RECORDS)));
  } catch {
    // 忽略存储不可用
  }
  window.dispatchEvent(new CustomEvent(CHANGE_EVENT));
}

export function recordDownload(record: DownloadRecord): void {
  const existing = loadDownloadHistory();
  const next = [record, ...existing.filter((item) => item.id !== record.id)].slice(0, MAX_RECORDS);
  saveDownloadHistory(next);
}

export function removeDownloadRecords(ids: string[]): void {
  if (!ids.length) return;
  const removeSet = new Set(ids);
  saveDownloadHistory(loadDownloadHistory().filter((item) => !removeSet.has(item.id)));
}

export function clearDownloadHistory(): void {
  saveDownloadHistory([]);
}

export function findDownloadedFilePath(trackId: string): string | null {
  const hit = loadDownloadHistory().find((item) => item.id === trackId && item.filePath);
  return hit?.filePath ?? null;
}

export function useDownloadHistory(): DownloadRecord[] {
  const [records, setRecords] = useState<DownloadRecord[]>(loadDownloadHistory);

  useEffect(() => {
    const sync = () => setRecords(loadDownloadHistory());
    window.addEventListener(CHANGE_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(CHANGE_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  return records;
}
