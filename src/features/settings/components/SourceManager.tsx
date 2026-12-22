import { useRef, useState } from "react";
import { audioEngine } from "../../../lib/audioEngine";
import { loadLxSource, parseLxScriptInfo } from "../../../lib/lxSourceRuntime";
import { usePlayer } from "../../../state/player";
import type { SourceConfig } from "../../../types";
import { Panel } from "../../../components/common/Panel";

export function SourceManager() {
  const { state, dispatch } = usePlayer();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const directoryInputRef = useRef<HTMLInputElement>(null);
  const scriptInputRef = useRef<HTMLInputElement>(null);
  const [showRemoteForm, setShowRemoteForm] = useState(false);
  const [remoteName, setRemoteName] = useState("");
  const [remoteUrl, setRemoteUrl] = useState("");

  async function openLocalAudio(file: File | undefined) {
    if (!file) return;
    await audioEngine.loadFile(file);
    if (state.isPlaying) await audioEngine.play();
    dispatch({ type: "showToast", message: `已载入本地音频：${file.name}` });
  }

  function addDirectory(files: FileList | null) {
    if (!files?.length) return;
    const first = files[0];
    const folderName = first.webkitRelativePath?.split("/")[0] || first.name;
    const source: SourceConfig = {
      id: `local-${Date.now()}`,
      name: folderName,
      kind: "local",
      endpoint: "",
      detail: `${files.length} 个音频文件`,
      enabled: true,
      priority: 60,
    };
    dispatch({ type: "addSource", source });
    dispatch({ type: "showToast", message: `已添加本地音源目录：${folderName}` });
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

  async function importSourceScript(file: File | undefined) {
    if (!file) return;
    try {
      const script = await file.text();
      const info = parseLxScriptInfo(script);
      dispatch({
        type: "addSource",
        source: {
          id: `script-${Date.now()}`,
          name: info.name || file.name,
          kind: "script",
          endpoint: file.name,
          script,
          detail: [info.version, info.description].filter(Boolean).join(" · "),
          enabled: true,
          priority: 120,
        },
      });
      dispatch({ type: "showToast", message: `已导入音源脚本：${info.name || file.name}` });
    } catch (error) {
      dispatch({
        type: "showToast",
        message: error instanceof Error ? error.message : "音源脚本导入失败",
      });
    }
  }

  async function checkScriptSource(source: SourceConfig) {
    if (source.kind !== "script") {
      dispatch({ type: "showToast", message: "该音源不是脚本插件，无需检测" });
      return;
    }
    try {
      const runtime = await loadLxSource({
        id: source.id,
        name: source.name,
        script: source.script,
        scriptUrl: source.scriptUrl,
      });
      const count = Object.keys(runtime.sources).length;
      dispatch({
        type: "showToast",
        message: `${runtime.info.name} 初始化成功 · ${count} 个平台音源`,
      });
    } catch (error) {
      dispatch({
        type: "showToast",
        message: error instanceof Error ? error.message : "音源脚本检测失败",
      });
    }
  }

  return (
    <>
      <Panel className="mt-6 p-5" label="添加音源">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <div className="text-sm font-medium text-white">添加音源</div>
            <div className="mt-1 text-xs text-white/45">打包版不内置音源，支持导入本地单曲、音乐目录、远端地址和脚本</div>
          </div>
          <span className="font-mono text-[10px] text-white/30">SOURCE / RESOLVER</span>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" onClick={() => fileInputRef.current?.click()} className="rounded-full border border-white/10 bg-white/10 px-3.5 py-2 text-xs text-white/80 transition hover:bg-white/15">打开本地单曲</button>
          <button type="button" onClick={() => directoryInputRef.current?.click()} className="rounded-full border border-white/10 bg-white/10 px-3.5 py-2 text-xs text-white/80 transition hover:bg-white/15">扫描音乐目录</button>
          <button type="button" onClick={() => scriptInputRef.current?.click()} className="rounded-full border border-white/10 bg-white/10 px-3.5 py-2 text-xs text-white/80 transition hover:bg-white/15">导入音源脚本</button>
          <button type="button" onClick={() => setShowRemoteForm((current) => !current)} className="rounded-full border border-white/10 bg-white/10 px-3.5 py-2 text-xs text-white/80 transition hover:bg-white/15">{showRemoteForm ? "收起远端音源" : "添加远端音源"}</button>
        </div>

        {showRemoteForm ? (
          <div className="mt-4 grid gap-2 rounded-lg border border-white/10 bg-black/15 p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto]">
            <input value={remoteName} onChange={(event) => setRemoteName(event.target.value)} placeholder="音源名称" aria-label="远端音源名称" className="min-w-0 rounded-md border border-white/10 bg-white/[0.06] px-3 py-2 text-sm text-white outline-none placeholder:text-white/35 focus:border-white/25" />
            <input value={remoteUrl} onChange={(event) => setRemoteUrl(event.target.value)} placeholder="https://example.com/api/music" aria-label="远端音源地址" className="min-w-0 rounded-md border border-white/10 bg-white/[0.06] px-3 py-2 font-mono text-xs text-white outline-none placeholder:text-white/35 focus:border-white/25" />
            <button type="button" onClick={addRemoteSource} className="rounded-md bg-white px-3 py-2 text-xs font-medium text-[#0b0b0f] transition hover:bg-white/90">添加</button>
          </div>
        ) : null}

        <input ref={fileInputRef} type="file" accept="audio/*,.mp3,.flac,.wav,.m4a,.ogg" className="hidden" onChange={(event) => { void openLocalAudio(event.target.files?.[0]); event.target.value = ""; }} />
        <input ref={directoryInputRef} type="file" webkitdirectory="" multiple className="hidden" onChange={(event) => { addDirectory(event.target.files); event.target.value = ""; }} />
        <input ref={scriptInputRef} type="file" accept=".js,text/javascript" className="hidden" onChange={(event) => { void importSourceScript(event.target.files?.[0]); event.target.value = ""; }} />

        {state.sources.length ? (
          <div className="mt-4 overflow-hidden rounded-lg border border-white/[0.08]">
            {state.sources.map((source) => (
              <div key={source.id} className="flex items-center justify-between gap-3 border-b border-white/[0.06] px-3 py-2.5 last:border-b-0">
                <label className="flex min-w-0 cursor-pointer items-center gap-2.5">
                  <input type="checkbox" checked={source.enabled} onChange={() => dispatch({ type: "toggleSource", id: source.id })} className="h-3.5 w-3.5 shrink-0 accent-[#fa586a]" />
                  <span className="min-w-0">
                    <span className="block truncate text-xs text-white/85">{source.name}</span>
                    <span className="mt-0.5 block truncate text-[10px] text-white/40">{source.kind === "local" ? "本地目录" : source.kind === "script" ? "音源脚本" : "远端音源"} · {source.detail}</span>
                  </span>
                </label>
                {source.kind === "script" ? (
                  <button type="button" onClick={() => void checkScriptSource(source)} className="shrink-0 text-[11px] text-white/45 transition hover:text-white">检测</button>
                ) : null}
                <button type="button" onClick={() => dispatch({ type: "removeSource", id: source.id })} className="shrink-0 text-[11px] text-white/45 transition hover:text-white">移除</button>
              </div>
            ))}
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
