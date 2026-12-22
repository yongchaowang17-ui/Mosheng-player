import { Panel } from "../../../components/common/Panel";
import { SectionHeader } from "../../../components/common/SectionHeader";
import { usePlayer } from "../../../state/player";
import { AppearancePanel } from "./AppearancePanel";
import { AboutPanel } from "./AboutPanel";
import { CachePanel } from "./CachePanel";
import { SourceManager } from "./SourceManager";

const MAC_SHORTCUTS = [
  { keys: "Space", desc: "播放 / 暂停" },
  { keys: "⌘ → / ⌘ ←", desc: "下一首 / 上一首" },
  { keys: "→ / ←", desc: "快进 / 快退 5 秒" },
  { keys: "⌘ ↑ / ⌘ ↓", desc: "增大 / 减小音量" },
  { keys: "⌘ ⇧ M / M", desc: "静音切换" },
  { keys: "⌘ L / L", desc: "喜欢 / 取消喜欢" },
  { keys: "⌘ S / ⌘ R", desc: "切换播放模式" },
  { keys: "⌘ U", desc: "打开 / 关闭待播清单" },
  { keys: "⌘ E", desc: "打开 / 关闭均衡器与音效" },
  { keys: "⌘ K / ⌘ F", desc: "聚焦全局搜索" },
  { keys: "⌘ 1 – ⌘ 5", desc: "切换 主页 / 播放 / 在线 / 本地 / 设置" },
  { keys: "⌘ ,", desc: "打开设置" },
];

export function SettingsView() {
  const { dispatch } = usePlayer();
  return (
    <section className="h-full overflow-y-auto px-4 pb-44 pt-[calc(var(--safe-top)+18px)] md:px-12 md:pb-28 md:pt-20">
      <div className="mx-auto max-w-4xl">
        <SectionHeader
          eyebrow="Settings"
          title="设置与音源"
          description="所有音源均以本地脚本插件运行。无账号体系、无云端同步。"
          action={
            <button
              type="button"
              onClick={() => dispatch({ type: "setView", view: "profile" })}
              className="inline-flex items-center gap-1 rounded-full border border-white/12 bg-white/[0.07] px-3 py-1.5 text-xs text-white/80 transition hover:bg-white/[0.14] hover:text-white md:hidden"
            >
              <span>← 返回我的</span>
            </button>
          }
        />
        <SourceManager />
        <AppearancePanel />
        <CachePanel />
        <Panel className="mt-5 hidden p-5 md:block" label="键盘快捷键">
          <div className="flex items-end justify-between gap-2">
            <div>
              <div className="text-sm font-medium text-white">macOS 快捷键</div>
              <div className="mt-1 text-xs text-white/45">参考 Apple Music 桌面端操作习惯，Windows / Linux 对应使用 Ctrl</div>
            </div>
            <span className="font-mono text-[10px] text-white/30">SHORTCUTS</span>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-x-6 gap-y-2">
            {MAC_SHORTCUTS.map((item) => (
              <div
                key={item.keys}
                className="flex items-center justify-between gap-3 border-b border-white/[0.06] py-1.5 text-xs"
              >
                <span className="text-white/65">{item.desc}</span>
                <kbd className="rounded border border-white/12 bg-white/[0.07] px-2 py-0.5 font-mono text-[11px] text-white/85">
                  {item.keys}
                </kbd>
              </div>
            ))}
          </div>
        </Panel>
        <AboutPanel />
      </div>
    </section>
  );
}
