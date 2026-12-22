import { PLATFORMS, type Platform } from "../hooks/useOnlineLibrary";

type Props = {
  value: Platform;
  onChange: (value: Platform) => void;
};

export function PlatformTabs({ value, onChange }: Props) {
  return (
    <div className="mt-6 flex flex-wrap gap-2" role="tablist" aria-label="音源平台">
      {PLATFORMS.map((item) => (
        <button
          key={item.id}
          type="button"
          role="tab"
          aria-selected={value === item.id}
          onClick={() => onChange(item.id)}
          className={`rounded-full border px-3.5 py-2 text-xs transition ${
            value === item.id
              ? "border-white bg-white text-[#0b0b0f]"
              : "border-white/10 bg-white/[0.06] text-white/55 hover:bg-white/10 hover:text-white"
          }`}
        >
          <span className="font-medium">{item.label}</span>
          <span className={`ml-2 text-[10px] ${value === item.id ? "text-black/50" : "text-white/35"}`}>
            {item.detail}
          </span>
        </button>
      ))}
    </div>
  );
}
