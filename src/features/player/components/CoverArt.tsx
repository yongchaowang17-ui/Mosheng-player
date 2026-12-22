import { useEffect, useState } from "react";
import { usePlayer } from "../../../state/player";

type Props = {
  sizeClass?: string;
  showHint?: boolean;
};

export function CoverArt({
  sizeClass = "aspect-square w-[min(72vw,250px)] sm:w-[310px] md:w-[360px]",
  showHint = true,
}: Props) {
  const { state, dispatch, currentTrack } = usePlayer();
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [currentTrack.imageUrl]);

  const hasImage = Boolean(currentTrack.imageUrl) && !imgFailed;

  function openPlayback() {
    dispatch({ type: "setView", view: "flow" });
  }

  return (
    <div className="group relative shrink-0">
      <div
        id="mainCover"
        className={`cover-art relative overflow-hidden rounded-2xl ring-1 ring-inset ring-white/15 ${sizeClass} ${
          state.isPlaying ? "" : "paused"
        } cursor-pointer`}
        style={{ background: currentTrack.cover }}
        onClick={openPlayback}
        role="button"
        tabIndex={0}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            openPlayback();
          }
        }}
      >
        {hasImage ? (
          <img
            key={currentTrack.imageUrl}
            src={currentTrack.imageUrl}
            alt={currentTrack.title}
            className="h-full w-full object-cover"
            onError={() => setImgFailed(true)}
          />
        ) : (
          <div className="flex h-full flex-col justify-between p-6 text-white">
            <div className="flex justify-between font-mono text-[11px] text-white/55">
              <span>MOSHENG · DISC</span>
              <span>{currentTrack.duration}</span>
            </div>
            <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-full border border-white/25">
              <div className="h-4 w-4 rounded-full bg-white/85" />
            </div>
            <div>
              <div className="truncate text-xl font-bold tracking-wide">{currentTrack.title}</div>
              <div className="mt-1 truncate text-xs text-white/70">{currentTrack.artist}</div>
            </div>
          </div>
        )}
      </div>
      {showHint ? (
        <span className="absolute -bottom-7 left-1/2 hidden -translate-x-1/2 whitespace-nowrap text-[11px] text-white/45 opacity-0 transition-opacity group-hover:opacity-100 md:block">
          点击查看正在播放
        </span>
      ) : null}
    </div>
  );
}
