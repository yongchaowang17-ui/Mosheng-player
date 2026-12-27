import { useRef, useState, type DragEvent } from "react";
import { addTrack } from "../../../data/tracks";
import { loadLxSource, parseLxScriptInfo } from "../../../lib/lxSourceRuntime";
import { usePlayer } from "../../../state/player";
import type { SourceConfig, Track } from "../../../types";
import { Panel } from "../../../components/common/Panel";

type CheckStatus =
  | { state: "checking" }
  | { state: "ok"; count: number }
  | { state: "error"; message: string };

type ImportSummary = {
  added: number;
  updated: number;
  skipped: number;
  failed: string[];
};

function buildScriptKey(name: string, version: string, fallback: string): string {
  const normalizedName = name.trim().toLowerCase();
  const normalizedVersion = version.trim().toLowerCase();
  return normalizedName ? `${normalizedName}@${normalizedVersion || "default"}` : fallback.toLowerCase();
}

function fileToLocalTrack(file: File): Track {
  const baseName = file.name.replace(/\.[^.]+$/, "").trim() || file.name;
  const parts = baseName.split(/\s*-\s*/);
  const artist = parts.length >= 2 ? parts[0].trim() : "本地音频";
  const title = parts.length >= 2 ? parts.slice(1).join(" - ").trim() : baseName;
  const url = URL.createObjectURL(file);
  return {
    id: `local-file:${file.name}:${file.size}:${file.lastModified}`,
    audioUrl: url,
    title,
    artist,
    album: "本地导入",
    duration: "0:00",
    current: "0:00",
    source: "本地文件",
    rawHsl: { h: 220, s: 45, l: 42 },
    cover: "linear-gradient(135deg, #1f2937 0%, #374151 50%, #111827 100%)",
    lyrics: ["本地音频文件", file.name],
  };
}

export function SourceManager() {
  const { state, dispatch } = usePlayer();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const directoryInputRef = useRef<HTMLInputElement>(null);
  const scriptInputRef = useRef<HTMLInputElement>(null);
  const scriptDirInputRef = useRef<HTMLInputElement>(null);

  const [showRemoteForm, setShowRemoteForm] = useState(false);
  const [remoteName, setRemoteName] = useState("");
  const [remoteUrl, setRemoteUrl] = useState("");
  const [dragActive, setDragActive] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importSummary, setImportSummary] = useState<ImportSummary | null>(null);
  const [checkResults, setCheckResults] = useState<Record<string, CheckStatus>>({});
  const [checkingAll, setCheckingAll] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  const scriptSources = state.sources.filter((source) => source.kind === "script");

  function openLocalAudio(file: File | undefined) {
    if (!file) return;
    const track = fileToLocalTrack(file);
    const index = addTrack(track);
    dispatch({ type: "selectTrack", index, autoPlay: true });
    dispatch({ type: "setView", view: "flow" });
    dispatch({ type: "showToast", message: `已载入并播放：${track.title}` });
  }

  function addDirectory(files: FileList | null) {
    if (!files?.length) return;
    const audioFiles = Array.from(files).filter((file) =>
      /\.(mp3|flac|wav|m4a|ogg)$/i.test(file.name),
    );
    if (!audioFiles.length) {
      dispatch({ type: "showToast", message: "所选目录中没有可识别的音频文件" });
      return;
    }
    const first = audioFiles[0];
    const folderName = first.webkitRelativePath?.split("/")[0] || first.name;
    let firstIndex = -1;
    audioFiles.forEach((file) => {
      const index = addTrack(fileToLocalTrack(file));
      if (firstIndex < 0) firstIndex = index;
    });
    const source: SourceConfig = {
      id: `local-${Date.now()}`,
      name: folderName,
      kind: "local",
      endpoint: "",
      detail: `${audioFiles.length} 个音频文件`,
      enabled: true,
      priority: 60,
    };
    dispatch({ type: "addSource", source });
    if (firstIndex >= 0 && !state.isPlaying) {
      dispatch({ type: "selectTrack", index: firstIndex, autoPlay: false });
    }
    dispatch({ type: "showToast", message: `已导入目录「${folderName}」中的 ${audioFiles.length} 首本地音频` });
  }

  function addRemoteSource() {
    const name = remoteName.trim();
    const url = remoteUrl.trim();
    if (!name || !url) {
      dispatch({ type: "showToast", message: "请填写音源名称和地址" });
      return;
    }
    try {
      new URL(url, window.location.href);
    } catch {
      dispatch({ type: "showToast", message: "音源地址格式不正确" });
      return;
    }
    dispatch({
      type: "addSource",
      source: {
        id: `remote-${Date.now()}`,
        name,
        kind: "remote",
        endpoint: url,
        detail: url,
        enabled: true,
        priority: 120,
      },
    });
    setRemoteName("");
    setRemoteUrl("");
    setShowRemoteForm(false);
    dispatch({ type: "showToast", message: `已添加远端音源：${name}` });
  }

  async function importSourceScripts(fileList: FileList | File[] | null) {
    if (!fileList) return;
    const files = Array.from(fileList).filter((file) =>
      /\.(js|mjs|cjs)$/i.test(file.name) || file.type.includes("javascript"),
    );
    if (!files.length) {
      dispatch({ type: "showToast", message: "未找到可导入的 .js 音源脚本" });
      return;
    }

    setImporting(true);
    setConfirmClear(false);

    const existingByKey = new Map<string, SourceConfig>();
    for (const source of state.sources) {
      if (source.kind !== "script" || !source.script) continue;
      const info = parseLxScriptInfo(source.script);
      existingByKey.set(buildScriptKey(info.name || source.name, info.version, source.endpoint), source);
    }

    const toUpsert: SourceConfig[] = [];
    let added = 0;
    let updated = 0;
    let skipped = 0;
    const failed: string[] = [];

    for (const file of files) {
      try {
        const script = await file.text();
        if (!script.trim()) {
          failed.push(`${file.name}（内容为空）`);
          continue;
        }
        const info = parseLxScriptInfo(script);
        const displayName = info.name || file.name.replace(/\.[^.]+$/, "");
        const key = buildScriptKey(displayName, info.version, file.name);
        const existing = existingByKey.get(key);

        if (existing) {
          if (existing.script === script) {
            skipped += 1;
            continue;
          }
          const nextSource: SourceConfig = {
            ...existing,
            name: displayName,
            endpoint: file.name,
            script,
            detail: [info.version, info.description].filter(Boolean).join(" · ") || file.name,
          };
          existingByKey.set(key, nextSource);
          toUpsert.push(nextSource);
          updated += 1;
          continue;
        }

        const newSource: SourceConfig = {
          id: `script-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          name: displayName,
          kind: "script",
          endpoint: file.name,
          script,
          detail: [info.version, info.description].filter(Boolean).join(" · ") || file.name,
          enabled: true,
          priority: 120,
        };
        existingByKey.set(key, newSource);
        toUpsert.push(newSource);
        added += 1;
      } catch (error) {
        const message = error instanceof Error ? error.message : "读取失败";
        failed.push(`${file.name}（${message}）`);
      }
    }

    if (toUpsert.length) {
      dispatch({ type: "upsertSources", sources: toUpsert });
      // 导入后立即后台自动初始化并更新可用状态，无需用户手动点“检测”
      void Promise.allSettled(toUpsert.map((source) => checkScriptSource(source)));
    }

    const summary: ImportSummary = { added, updated, skipped, failed };
    setImportSummary(summary);
    setImporting(false);

    const parts = [
      added ? `新增 ${added}` : "",
      updated ? `更新 ${updated}` : "",
      skipped ? `跳过重复 ${skipped}` : "",
      failed.length ? `失败 ${failed.length}` : "",
    ].filter(Boolean);
    dispatch({
      type: "showToast",
      message: parts.length ? `批量导入完成：${parts.join("，")}` : "没有可导入的音源脚本",
    });
  }

  async function checkScriptSource(source: SourceConfig): Promise<boolean> {
    if (source.kind !== "script") return false;
    setCheckResults((prev) => ({ ...prev, [source.id]: { state: "checking" } }));
    try {
      const runtime = await loadLxSource({
        id: source.id,
        name: source.name,
        script: source.script,
        scriptUrl: source.scriptUrl,
      });
      const count = Object.keys(runtime.sources).length;
      setCheckResults((prev) => ({ ...prev, [source.id]: { state: "ok", count } }));
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : "初始化失败";
      setCheckResults((prev) => ({ ...prev, [source.id]: { state: "error", message } }));
      return false;
    }
  }

  async function checkAllScripts() {
    if (!scriptSources.length || checkingAll) return;
    setCheckingAll(true);
    let okCount = 0;
    let failCount = 0;
    for (const source of scriptSources) {
      const ok = await checkScriptSource(source);
      if (ok) okCount += 1;
      else failCount += 1;
    }
    setCheckingAll(false);
    dispatch({
      type: "showToast",
      message: `检测完成：${okCount} 个可用${failCount ? `，${failCount} 个异常` : ""}`,
    });
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragActive(false);
    void importSourceScripts(event.dataTransfer.files);
  }

  function handleClearAll() {
    if (!confirmClear) {
      setConfirmClear(true);
      window.setTimeout(() => setConfirmClear(false), 3000);
      return;
    }
    dispatch({ type: "setSources", sources: [] });
    setCheckResults({});
    setImportSummary(null);
    setConfirmClear(false);
    dispatch({ type: "showToast", message: "已清空全部音源" });
  }

  return (
    <>
      <Panel className="mt-6 p-5" label="添加音源">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <div className="text-sm font-medium text-white">添加音源</div>
            <div className="mt-1 text-xs text-white/45">
              打包版不内置音源，支持批量导入 `.js` 脚本、整个脚本目录或直接拖入
            </div>
          </div>
          <span className="font-mono text-[10px] text-white/30">SOURCE / RESOLVER</span>
        </div>

        <div
          onDragOver={(event) => {
            event.preventDefault();
            if (!dragActive) setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={handleDrop}
          className={`mt-4 rounded-xl border border-dashed p-3 transition ${
            dragActive
              ? "border-[var(--accent-dynamic)] bg-white/[0.08]"
              : "border-white/15 bg-black/10"
          }`}
        >
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={importing}
              onClick={() => scriptInputRef.current?.click()}
              className="rounded-full bg-white px-3.5 py-2 text-xs font-medium text-[#0b0b0f] transition hover:bg-white/90 disabled:opacity-50"
            >
              {importing ? "导入中..." : "批量导入脚本"}
            </button>
            <button
              type="button"
              disabled={importing}
              onClick={() => scriptDirInputRef.current?.click()}
              className="rounded-full border border-white/10 bg-white/10 px-3.5 py-2 text-xs text-white/80 transition hover:bg-white/15 disabled:opacity-50"
            >
              导入脚本目录
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="rounded-full border border-white/10 bg-white/10 px-3.5 py-2 text-xs text-white/80 transition hover:bg-white/15"
            >
              打开本地单曲
            </button>
            <button
              type="button"
              onClick={() => directoryInputRef.current?.click()}
              className="rounded-full border border-white/10 bg-white/10 px-3.5 py-2 text-xs text-white/80 transition hover:bg-white/15"
            >
              扫描音乐目录
            </button>
            <button
              type="button"
              onClick={() => setShowRemoteForm((current) => !current)}
              className="rounded-full border border-white/10 bg-white/10 px-3.5 py-2 text-xs text-white/80 transition hover:bg-white/15"
            >
              {showRemoteForm ? "收起远端音源" : "添加远端音源"}
            </button>
          </div>
          <p className="mt-2 text-[11px] text-white/35">
            {dragActive ? "松开鼠标即可批量导入 .js 音源脚本" : "支持按住 Cmd/Ctrl 多选，或将多个 .js 文件拖入此区域"}
          </p>
        </div>

        {importSummary ? (
          <div className="mt-3 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2 text-xs text-white/75">
            <div className="flex items-center justify-between gap-2">
              <span>
                导入结果：新增 {importSummary.added}，更新 {importSummary.updated}，跳过重复 {importSummary.skipped}
                {importSummary.failed.length ? `，失败 ${importSummary.failed.length}` : ""}
              </span>
              <button
                type="button"
                onClick={() => setImportSummary(null)}
                className="text-[11px] text-white/40 transition hover:text-white"
              >
                收起
              </button>
            </div>
            {importSummary.failed.length ? (
              <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-[11px] text-rose-300/90">
                {importSummary.failed.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}

        {showRemoteForm ? (
          <div className="mt-4 grid gap-2 rounded-lg border border-white/10 bg-black/15 p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto]">
            <input value={remoteName} onChange={(event) => setRemoteName(event.target.value)} placeholder="音源名称" aria-label="远端音源名称" className="min-w-0 rounded-md border border-white/10 bg-white/[0.06] px-3 py-2 text-sm text-white outline-none placeholder:text-white/35 focus:border-white/25" />
            <input value={remoteUrl} onChange={(event) => setRemoteUrl(event.target.value)} placeholder="https://example.com/api/music" aria-label="远端音源地址" className="min-w-0 rounded-md border border-white/10 bg-white/[0.06] px-3 py-2 font-mono text-xs text-white outline-none placeholder:text-white/35 focus:border-white/25" />
            <button type="button" onClick={addRemoteSource} className="rounded-md bg-white px-3 py-2 text-xs font-medium text-[#0b0b0f] transition hover:bg-white/90">添加</button>
          </div>
        ) : null}

        <input ref={fileInputRef} type="file" accept="audio/*,.mp3,.flac,.wav,.m4a,.ogg" className="hidden" onChange={(event) => { openLocalAudio(event.target.files?.[0]); event.target.value = ""; }} />
        <input ref={directoryInputRef} type="file" webkitdirectory="" multiple className="hidden" onChange={(event) => { addDirectory(event.target.files); event.target.value = ""; }} />
        <input ref={scriptInputRef} type="file" accept=".js,.mjs,.cjs,text/javascript" multiple className="hidden" onChange={(event) => { void importSourceScripts(event.target.files); event.target.value = ""; }} />
        <input ref={scriptDirInputRef} type="file" webkitdirectory="" multiple className="hidden" onChange={(event) => { void importSourceScripts(event.target.files); event.target.value = ""; }} />

        {state.sources.length ? (
          <div className="mt-4">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-white/45">
              <span>
                共 {state.sources.length} 个音源（已启用 {state.sources.filter((item) => item.enabled).length} 个）
              </span>
              <div className="flex flex-wrap items-center gap-3">
                {scriptSources.length ? (
                  <button
                    type="button"
                    disabled={checkingAll}
                    onClick={() => void checkAllScripts()}
                    className="transition hover:text-white disabled:opacity-50"
                  >
                    {checkingAll ? "检测中..." : "全部检测"}
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => dispatch({ type: "setAllSourcesEnabled", enabled: true })}
                  className="transition hover:text-white"
                >
                  全部启用
                </button>
                <button
                  type="button"
                  onClick={() => dispatch({ type: "setAllSourcesEnabled", enabled: false })}
                  className="transition hover:text-white"
                >
                  全部禁用
                </button>
                <button
                  type="button"
                  onClick={handleClearAll}
                  className={`transition ${confirmClear ? "text-rose-400 hover:text-rose-300" : "hover:text-white"}`}
                >
                  {confirmClear ? "确认清空" : "清空"}
                </button>
              </div>
            </div>

            <div className="overflow-hidden rounded-lg border border-white/[0.08]">
              {state.sources.map((source) => {
                const status = checkResults[source.id];
                return (
                  <div key={source.id} className="flex items-center justify-between gap-3 border-b border-white/[0.06] px-3 py-2.5 last:border-b-0">
                    <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5">
                      <input type="checkbox" checked={source.enabled} onChange={() => dispatch({ type: "toggleSource", id: source.id })} className="h-3.5 w-3.5 shrink-0 accent-[#fa586a]" />
                      <span className="min-w-0">
                        <span className="flex items-center gap-2">
                          <span className="truncate text-xs text-white/85">{source.name}</span>
                          {status?.state === "checking" ? (
                            <span className="shrink-0 rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-white/60">检测中</span>
                          ) : status?.state === "ok" ? (
                            <span className="shrink-0 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-300">
                              可用 · {status.count} 平台
                            </span>
                          ) : status?.state === "error" ? (
                            <span title={status.message} className="shrink-0 rounded bg-rose-500/15 px-1.5 py-0.5 text-[10px] text-rose-300">
                              失败
                            </span>
                          ) : null}
                        </span>
                        <span className="mt-0.5 block truncate text-[10px] text-white/40">
                          {source.kind === "local" ? "本地目录" : source.kind === "script" ? "音源脚本" : "远端音源"} · {source.detail}
                        </span>
                      </span>
                    </label>
                    {source.kind === "script" ? (
                      <button
                        type="button"
                        onClick={() => void checkScriptSource(source).then((ok) => {
                          if (ok) return;
                          dispatch({ type: "showToast", message: `${source.name} 初始化失败，鼠标悬停“失败”可查看原因` });
                        })}
                        className="shrink-0 text-[11px] text-white/45 transition hover:text-white"
                      >
                        检测
                      </button>
                    ) : null}
                    <button type="button" onClick={() => dispatch({ type: "removeSource", id: source.id })} className="shrink-0 text-[11px] text-white/45 transition hover:text-white">移除</button>
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}
      </Panel>

      <Panel className="mt-5 flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between" label="快速试听">
        <div className="min-w-0">
          <div className="text-sm text-white">快速试听本地音频</div>
          <div className="mt-1 truncate text-xs text-white/45">选择 MP3、FLAC、WAV、M4A 或 OGG，音频会经过当前音效管线播放</div>
        </div>
        <button type="button" onClick={() => fileInputRef.current?.click()} className="shrink-0 rounded-full border border-white/10 bg-white/10 px-3.5 py-2 text-xs text-white/80 transition hover:bg-white/15">打开本地音频</button>
      </Panel>
    </>
  );
}
