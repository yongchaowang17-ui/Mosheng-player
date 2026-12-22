import { usePlayer } from "../../../state/player";
import { Panel } from "../../../components/common/Panel";

export function CachePanel() {
  const { dispatch } = usePlayer();
  return (
    <Panel className="mt-5 p-5" label="缓存与推荐策略">
      <div className="flex items-center justify-between gap-4">
        <div>
          <div className="text-sm text-white">本地音频缓存</div>
          <div className="mt-1 text-xs tabular-nums text-white/45">已用 480 MB / 上限 2 GB</div>
        </div>
        <button type="button" onClick={() => dispatch({ type: "showToast", message: "缓存清理任务已加入本地队列" })} className="rounded-full border border-white/10 bg-white/10 px-3 py-1.5 text-xs text-white/75 transition hover:bg-white/15">清理</button>
      </div>
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/10">
        <div className="h-full w-[24%] rounded-full accent-bg" />
      </div>
      <div className="mt-5 flex flex-col gap-3 border-t border-white/[0.08] pt-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="text-sm text-white">推荐策略</div>
          <div className="mt-1 text-xs text-white/45">在线优先 · 音源不支持推荐时自动降级为「本地加权」</div>
        </div>
        <span className="source-badge self-start sm:self-auto">自动降级</span>
      </div>
    </Panel>
  );
}
