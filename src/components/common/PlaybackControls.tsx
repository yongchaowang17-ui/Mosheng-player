import { usePlayer } from "../../state/player";
import { EqualizerIcon, HeartIcon, NextIcon, PauseIcon, PlayIcon, PreviousIcon, QueueIcon } from "../Icons";

type Props = {
  showExtras?: boolean;
  size?: "md" | "lg";
};

export function PlaybackControls({ showExtras = true, size = "md" }: Props) {
  const { state, dispatch } = usePlayer();
  const iconSize = size === "lg" ? "h-6 w-6" : "h-5 w-5";
  const playSize = size === "lg" ? "h-12 w-12" : "h-11 w-11";

  return (
    <div className="flex items-center justify-center gap-6">
      <button
        type="button"
        aria-label="上一首"
        onClick={() => dispatch({ type: "prevTrack" })}
        className="rounded-full p-2 text-white/70 transition hover:text-white"
      >
        <PreviousIcon className={iconSize} />
      </button>
      <button
        type="button"
        aria-label={state.isPlaying ? "暂停" : "播放"}
        onClick={() => dispatch({ type: "togglePlay" })}
        className={`flex items-center justify-center rounded-full bg-white text-[#0b0b0f] shadow-lg transition hover:scale-105 ${playSize}`}
      >
        {state.isPlaying ? <PauseIcon className="h-5 w-5" /> : <PlayIcon className="ml-0.5 h-5 w-5" />}
      </button>
      <button
        type="button"
        aria-label="下一首"
        onClick={() => dispatch({ type: "nextTrack" })}
        className="rounded-full p-2 text-white/70 transition hover:text-white"
      >
        <NextIcon className={iconSize} />
      </button>
      {showExtras ? (
        <>
          <button
            type="button"
            aria-label={state.isLiked ? "取消点赞" : "点赞"}
            onClick={() => dispatch({ type: "toggleLike" })}
            className="rounded-full p-2 text-white/60 transition hover:bg-white/10 hover:text-white"
          >
            <HeartIcon className="h-5 w-5" fill={state.isLiked ? "var(--accent-dynamic)" : "none"} />
          </button>
          <button
            type="button"
            aria-label="打开声音与音效"
            onClick={() => dispatch({ type: "toggleEq" })}
            className="rounded-full p-2 text-white/60 transition hover:bg-white/10 hover:text-white"
          >
            <EqualizerIcon className="h-5 w-5" />
          </button>
          <button
            type="button"
            aria-label="打开播放队列"
            onClick={() => dispatch({ type: "toggleQueue", open: true })}
            className="rounded-full p-2 text-white/60 transition hover:bg-white/10 hover:text-white"
          >
            <QueueIcon className="h-5 w-5" />
          </button>
        </>
      ) : null}
    </div>
  );
}
