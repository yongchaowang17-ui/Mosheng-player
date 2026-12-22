import { useState } from "react";
import packageJson from "../../../../package.json";
import { Panel } from "../../../components/common/Panel";
import { getAppIconSrc, useAppearance } from "../../../lib/appearance";
import { isTauriRuntime, request } from "../../../lib/http";
import { usePlayer } from "../../../state/player";

const GITHUB_REPO = "yongchaowang17-ui/Mosheng-player";
const GITHUB_URL = `https://github.com/${GITHUB_REPO}`;
const RELEASES_URL = `${GITHUB_URL}/releases`;

type UpdateState =
  | { status: "idle" }
  | { status: "checking" }
  | { status: "latest"; tag: string; url: string; publishedAt?: string }
  | { status: "available"; tag: string; url: string; notes: string; publishedAt?: string }
  | { status: "error"; message: string };

function compareSemver(a: string, b: string): number {
  const pa = a.replace(/^v/i, "").split(".").map((n) => Number.parseInt(n, 10) || 0);
  const pb = b.replace(/^v/i, "").split(".").map((n) => Number.parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

function detectPlatformLabel(): string {
  if (typeof navigator === "undefined") return "Tauri 2";
  const ua = navigator.userAgent;
  const host = /Android/i.test(ua)
    ? "Android"
    : /Mac/i.test(ua)
      ? "macOS"
      : /Win/i.test(ua)
        ? "Windows"
        : /Linux/i.test(ua)
          ? "Linux"
          : "Web";
  return isTauriRuntime() ? `Tauri 2 · ${host}` : `Web · ${host}`;
}

export function AboutPanel() {
  const { dispatch } = usePlayer();
  const appearance = useAppearance();
  const appIcon = getAppIconSrc(appearance.appIcon);
  const [updateState, setUpdateState] = useState<UpdateState>({ status: "idle" });

  const details = [
    { label: "应用版本", value: `v${packageJson.version}` },
    { label: "运行平台", value: detectPlatformLabel() },
    { label: "技术栈", value: "Tauri 2 · React · Rust" },
    { label: "更新通道", value: "GitHub Releases" },
  ];

  async function checkUpdates() {
    setUpdateState({ status: "checking" });
    try {
      const response = await request(
        `https://api.github.com/repos/${GITHUB_REPO}/releases/latest`,
        {
          headers: {
            Accept: "application/vnd.github+json",
            "User-Agent": "Mosheng-Player",
          },
        },
      );
      if (!response.ok) {
        throw new Error(`检查失败（HTTP ${response.status}）`);
      }
      const data = (await response.json()) as {
        tag_name?: string;
        html_url?: string;
        body?: string;
        published_at?: string;
      };
      const tag = data.tag_name || `v${packageJson.version}`;
      const url = data.html_url || RELEASES_URL;
      const publishedAt = data.published_at
        ? new Date(data.published_at).toLocaleDateString("zh-CN")
        : undefined;

      if (compareSemver(tag, packageJson.version) > 0) {
        setUpdateState({
          status: "available",
          tag,
          url,
          notes: (data.body || "").trim(),
          publishedAt,
        });
        dispatch({ type: "showToast", message: `发现新版本 ${tag}` });
      } else {
        setUpdateState({ status: "latest", tag, url, publishedAt });
        dispatch({ type: "showToast", message: `当前已是最新版本（${tag}）` });
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "网络请求失败";
      setUpdateState({ status: "error", message });
      dispatch({ type: "showToast", message: "检查更新失败，可直接前往 GitHub Releases 查看" });
    }
  }

  async function copyGithubUrl() {
    try {
      await navigator.clipboard.writeText(GITHUB_URL);
      dispatch({ type: "showToast", message: "已复制 GitHub 仓库地址" });
    } catch {
      dispatch({ type: "showToast", message: GITHUB_URL });
    }
  }

  return (
    <Panel className="mt-5 overflow-hidden p-5" label="关于墨声">
      <div className="flex items-start gap-4">
        <img
          src={appIcon}
          alt=""
          className="h-14 w-14 shrink-0 rounded-xl border border-white/10 object-cover shadow-[0_12px_28px_rgba(0,0,0,0.28)]"
        />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-semibold text-white">墨声 Mosheng</h3>
            <span className="source-badge">v{packageJson.version}</span>
          </div>
          <p className="mt-2 max-w-2xl text-xs leading-5 text-white/50">
            本地优先的跨平台音乐播放器。音源、播放记录与偏好设置保存在当前设备，不依赖账号体系，也不进行云端同步。
          </p>
        </div>
      </div>

      <dl className="mt-5 grid grid-cols-1 gap-x-6 gap-y-3 border-t border-white/[0.08] pt-4 sm:grid-cols-2">
        {details.map((detail) => (
          <div key={detail.label} className="flex items-baseline justify-between gap-4 text-xs">
            <dt className="shrink-0 text-white/40">{detail.label}</dt>
            <dd className="truncate text-right text-white/75">{detail.value}</dd>
          </div>
        ))}
        <div className="flex items-baseline justify-between gap-4 text-xs sm:col-span-2">
          <dt className="shrink-0 text-white/40">GitHub 仓库</dt>
          <dd className="flex min-w-0 items-center gap-2">
            <a
              href={GITHUB_URL}
              target="_blank"
              rel="noreferrer"
              className="truncate font-mono text-[11px] text-white/80 underline decoration-white/25 underline-offset-4 transition hover:text-white"
            >
              {GITHUB_URL}
            </a>
            <button
              type="button"
              onClick={() => void copyGithubUrl()}
              className="shrink-0 rounded-md border border-white/10 bg-white/[0.06] px-2 py-0.5 text-[10px] text-white/65 transition hover:bg-white/15 hover:text-white"
            >
              复制
            </button>
          </dd>
        </div>
      </dl>

      <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-white/[0.08] pt-4">
        <button
          type="button"
          disabled={updateState.status === "checking"}
          onClick={() => void checkUpdates()}
          className="rounded-full bg-white px-3.5 py-2 text-xs font-medium text-[#0b0b0f] transition hover:bg-white/90 disabled:opacity-50"
        >
          {updateState.status === "checking" ? "正在检查更新…" : "检查更新"}
        </button>
        <a
          href={RELEASES_URL}
          target="_blank"
          rel="noreferrer"
          className="rounded-full border border-white/10 bg-white/10 px-3.5 py-2 text-xs text-white/80 transition hover:bg-white/15 hover:text-white"
        >
          前往 GitHub Releases
        </a>
        {updateState.status === "latest" ? (
          <span className="text-xs text-emerald-300/90">
            已是最新版 {updateState.tag}
            {updateState.publishedAt ? ` · ${updateState.publishedAt}` : ""}
          </span>
        ) : null}
        {updateState.status === "error" ? (
          <span className="text-xs text-rose-300/90">{updateState.message}</span>
        ) : null}
      </div>

      {updateState.status === "available" ? (
        <div className="mt-3 rounded-xl border border-white/12 bg-white/[0.05] p-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium accent-text">
              发现新版本 {updateState.tag}
              {updateState.publishedAt ? `（${updateState.publishedAt}）` : ""}
            </span>
            <a
              href={updateState.url}
              target="_blank"
              rel="noreferrer"
              className="rounded-full bg-white px-3 py-1 text-[11px] font-medium text-[#0b0b0f] transition hover:bg-white/90"
            >
              下载更新
            </a>
          </div>
          {updateState.notes ? (
            <p className="mt-2 whitespace-pre-line text-[11px] leading-5 text-white/60">
              {updateState.notes.slice(0, 360)}
            </p>
          ) : null}
        </div>
      ) : null}
    </Panel>
  );
}
