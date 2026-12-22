import packageJson from "../../../../package.json";
import appIcon from "../../../../src-tauri/icons/icon.png";
import { Panel } from "../../../components/common/Panel";

const details = [
  { label: "应用版本", value: `v${packageJson.version}` },
  { label: "运行平台", value: "Tauri 2 桌面端" },
  { label: "技术栈", value: "React · TypeScript" },
  { label: "数据模式", value: "本地优先" },
];

export function AboutPanel() {
  return (
    <Panel className="mt-5 overflow-hidden p-5" label="关于墨声">
      <div className="flex items-start gap-4">
        <img
          src={appIcon}
          alt=""
          className="h-14 w-14 shrink-0 rounded-xl border border-white/10 object-cover shadow-[0_12px_28px_rgba(0,0,0,0.28)]"
        />
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-semibold text-white">墨声 Mosheng</h3>
            <span className="source-badge">v{packageJson.version}</span>
          </div>
          <p className="mt-2 max-w-2xl text-xs leading-5 text-white/50">
            本地优先的桌面音乐播放器。音源、播放记录与偏好设置保存在当前设备，不依赖账号体系，也不进行云端同步。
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
      </dl>
    </Panel>
  );
}
