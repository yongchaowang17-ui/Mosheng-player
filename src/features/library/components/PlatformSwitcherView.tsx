import { SectionHeader } from "../../../components/common/SectionHeader";
import { Panel } from "../../../components/common/Panel";
import { usePlayer } from "../../../state/player";
import type { SourcePlatform } from "../../../types";

const PLATFORMS: Array<{
  id: SourcePlatform;
  name: string;
  short: string;
  detail: string;
  quality: string;
}> = [
  { id: "kw", name: "酷我音乐", short: "酷我", detail: "官方与聚合后端", quality: "128k / 320k / FLAC" },
  { id: "kg", name: "酷狗音乐", short: "酷狗", detail: "哈喽酷狗与聚合后端", quality: "128k / 320k / FLAC" },
  { id: "tx", name: "QQ 音乐", short: "QQ", detail: "企鹅音乐后端", quality: "128k / 320k / FLAC" },
  { id: "wy", name: "网易云音乐", short: "网易", detail: "网易云后端", quality: "128k / 320k / FLAC" },
  { id: "mg", name: "咪咕音乐", short: "咪咕", detail: "咪咕音乐后端", quality: "128k / 320k / FLAC" },
];

export function PlatformSwitcherView() {
  const { state, dispatch } = usePlayer();

  return (
    <section className="h-full overflow-y-auto px-6 pb-28 pt-20 md:px-12">
      <div className="mx-auto max-w-4xl">
        <SectionHeader
          eyebrow="Source Platforms"
          title="音源平台"
          description="切换音源脚本识别出来的平台，搜索与播放会使用当前平台"
        />

        <Panel className="mt-6 p-3" label="已识别平台">
          <div className="grid gap-2 sm:grid-cols-2">
            {PLATFORMS.map((platform) => {
              const active = state.activePlatform === platform.id;
              return (
                <button
                  key={platform.id}
                  type="button"
                  onClick={() => {
                    dispatch({ type: "setActivePlatform", platform: platform.id });
                    dispatch({ type: "setView", view: "library" });
                    dispatch({
                      type: "showToast",
                      message: `已切换到 ${platform.name}`,
                    });
                  }}
                  className={`flex items-center gap-3 rounded-lg border p-3 text-left transition ${
                    active
                      ? "border-[var(--accent-dynamic)] bg-[var(--accent-dynamic)]/10"
                      : "border-white/10 bg-white/[0.04] hover:bg-white/[0.08]"
                  }`}
                >
                  <span
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border font-mono text-xs ${
                      active
                        ? "border-[var(--accent-dynamic)] text-white"
                        : "border-white/10 bg-white/[0.06] text-white/55"
                    }`}
                  >
                    {platform.short}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm text-white">{platform.name}</span>
                    <span className="mt-0.5 block truncate text-[11px] text-white/45">
                      {platform.detail} · {platform.quality}
                    </span>
                  </span>
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full ${
                      active ? "accent-bg" : "bg-white/20"
                    }`}
                  />
                </button>
              );
            })}
          </div>
        </Panel>

        <div className="mt-5 flex flex-col gap-3 rounded-xl border border-white/10 bg-white/[0.045] p-4 text-xs text-white/50 backdrop-blur-xl sm:flex-row sm:items-center sm:justify-between">
          <span>
            当前平台：<strong className="font-medium text-white">
              {PLATFORMS.find((platform) => platform.id === state.activePlatform)?.name ?? "未选择"}
            </strong>
          </span>
          <button
            type="button"
            onClick={() => dispatch({ type: "setView", view: "library" })}
            className="self-start rounded-full border border-white/10 bg-white/10 px-3 py-1.5 text-white/70 transition hover:bg-white/15 hover:text-white sm:self-auto"
          >
            去在线曲库搜索
          </button>
        </div>
      </div>
    </section>
  );
}
