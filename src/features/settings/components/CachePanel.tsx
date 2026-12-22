import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { isTauriRuntime } from "../../../lib/http";
import { AUDIO_QUALITY_OPTIONS, usePreferredQuality } from "../../../lib/playbackPrefs";
import { usePlayer } from "../../../state/player";
import { Panel } from "../../../components/common/Panel";

type StorageStats = {
  cacheBytes: number;
  dataBytes: number;
  downloadBytes: number;
  downloadFiles: number;
  webBytes: number;
  totalBytes: number;
};

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function measureLocalStorageBytes(): number {
  try {
    let total = 0;
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (!key) continue;
      const value = window.localStorage.getItem(key) ?? "";
      total += (key.length + value.length) * 2;
    }
    return total;
  } catch {
    return 0;
  }
}

export function CachePanel() {
  const { dispatch } = usePlayer();
  const [quality, setQuality] = usePreferredQuality();
  const [stats, setStats] = useState<StorageStats | null>(null);
  const [loading, setLoading] = useState(false);
  const [clearing, setClearing] = useState(false);

  const refreshUsage = useCallback(async () => {
    setLoading(true);
    try {
      let webBytes = measureLocalStorageBytes();
      if (typeof navigator !== "undefined" && navigator.storage?.estimate) {
        try {
          const estimate = await navigator.storage.estimate();
          if (typeof estimate.usage === "number" && estimate.usage > webBytes) {
            webBytes = estimate.usage;
          }
        } catch {
          // ignore web storage estimate error
        }
      }

      if (isTauriRuntime()) {
        const native = await invoke<{
          cacheBytes: number;
          dataBytes: number;
          downloadBytes: number;
          downloadFiles: number;
          totalBytes: number;
        }>("get_storage_usage");
        setStats({
          cacheBytes: native.cacheBytes,
          dataBytes: native.dataBytes,
          downloadBytes: native.downloadBytes,
          downloadFiles: native.downloadFiles,
          webBytes,
          totalBytes: native.totalBytes + webBytes,
        });
      } else {
        setStats({
          cacheBytes: 0,
          dataBytes: 0,
          downloadBytes: 0,
          downloadFiles: 0,
          webBytes,
          totalBytes: webBytes,
        });
      }
    } catch {
      const webBytes = measureLocalStorageBytes();
      setStats({
        cacheBytes: 0,
        dataBytes: 0,
        downloadBytes: 0,
        downloadFiles: 0,
        webBytes,
        totalBytes: webBytes,
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshUsage();
  }, [refreshUsage]);

  async function handleClearCache() {
    if (clearing) return;
    setClearing(true);
    try {
      let freed = 0;
      if (isTauriRuntime()) {
        freed = await invoke<number>("clear_app_cache");
      }
      if ("caches" in window) {
        const keys = await window.caches.keys();
        await Promise.all(keys.map((key) => window.caches.delete(key)));
      }
      await refreshUsage();
      dispatch({
        type: "showToast",
        message: freed > 0 ? `已清理 ${formatBytes(freed)} 缓存` : "缓存已清理完成",
      });
    } catch (error) {
      dispatch({
        type: "showToast",
        message: error instanceof Error ? error.message : "清理缓存失败",
      });
    } finally {
      setClearing(false);
    }
  }

  return (
    <Panel className="mt-5 p-5" label="音质与存储空间">
      <div>
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="text-sm font-medium text-white">在线播放与下载音质</div>
            <div className="mt-0.5 text-xs text-white/45">切换后将在下一首或重新解析音源时生效</div>
          </div>
          <span className="source-badge">{quality.toUpperCase()}</span>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {AUDIO_QUALITY_OPTIONS.map((item) => {
            const active = quality === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setQuality(item.id);
                  dispatch({ type: "showToast", message: `已切换音质为 ${item.label}` });
                }}
                className={`rounded-xl border px-3 py-2.5 text-left transition active:scale-[0.98] ${
                  active
                    ? "border-[var(--accent-dynamic)] bg-[var(--accent-dynamic)]/15 text-white"
                    : "border-white/10 bg-white/[0.04] text-white/75 hover:bg-white/[0.08]"
                }`}
              >
                <div className={`text-xs font-semibold ${active ? "accent-text" : "text-white"}`}>{item.label}</div>
                <div className="mt-0.5 text-[11px] text-white/45">{item.desc}</div>
              </button>
            );
          })}
        </div>
      </div>

      <div className="mt-5 border-t border-white/[0.08] pt-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="text-sm font-medium text-white">实际空间占用</div>
            <div className="mt-0.5 text-xs tabular-nums text-white/50">
              {stats ? `总计 ${formatBytes(stats.totalBytes)}（不设缓存上限）` : "正在统计本地占用…"}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              disabled={loading}
              onClick={() => void refreshUsage()}
              className="rounded-full border border-white/10 bg-white/[0.06] px-3 py-1.5 text-xs text-white/75 transition hover:bg-white/12 disabled:opacity-50"
            >
              {loading ? "统计中…" : "刷新"}
            </button>
            <button
              type="button"
              disabled={clearing}
              onClick={() => void handleClearCache()}
              className="rounded-full border border-white/10 bg-white/10 px-3 py-1.5 text-xs text-white/85 transition hover:bg-white/15 disabled:opacity-50"
            >
              {clearing ? "清理中…" : "清理缓存"}
            </button>
          </div>
        </div>

        <div className="mt-3 grid grid-cols-3 gap-2">
          <div className="rounded-xl border border-white/[0.07] bg-white/[0.03] px-3 py-2.5">
            <div className="text-[11px] text-white/45">系统缓存</div>
            <div className="mt-1 text-xs font-semibold tabular-nums text-white">
              {stats ? formatBytes(stats.cacheBytes) : "--"}
            </div>
          </div>
          <div className="rounded-xl border border-white/[0.07] bg-white/[0.03] px-3 py-2.5">
            <div className="text-[11px] text-white/45">应用数据</div>
            <div className="mt-1 text-xs font-semibold tabular-nums text-white">
              {stats ? formatBytes(stats.dataBytes + stats.webBytes) : "--"}
            </div>
          </div>
          <div className="rounded-xl border border-white/[0.07] bg-white/[0.03] px-3 py-2.5">
            <div className="text-[11px] text-white/45">已下载歌曲</div>
            <div className="mt-1 text-xs font-semibold tabular-nums text-white">
              {stats ? `${formatBytes(stats.downloadBytes)}${stats.downloadFiles ? ` · ${stats.downloadFiles}首` : ""}` : "--"}
            </div>
          </div>
        </div>
      </div>
    </Panel>
  );
}
