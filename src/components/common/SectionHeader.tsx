import type { ReactNode } from "react";

type Props = {
  eyebrow: string;
  title: string;
  description?: string;
  action?: ReactNode;
  onTitleClick?: () => void;
};

export function SectionHeader({ eyebrow, title, description, action, onTitleClick }: Props) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <span className="text-[11px] font-medium uppercase tracking-[0.14em] text-white/40">{eyebrow}</span>
          <h2 className="mt-1 truncate text-2xl font-semibold tracking-tight text-white">
            {onTitleClick ? (
              <button
                type="button"
                onClick={onTitleClick}
                aria-label={`${title}，切换音源平台`}
                className="group inline-flex max-w-full items-center gap-2 rounded-md text-left transition hover:text-white/80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#fa586a]"
              >
                <span className="truncate">{title}</span>
                <span aria-hidden="true" className="text-base font-normal text-white/40 transition group-hover:text-white/70">
                  ⌄
                </span>
              </button>
            ) : (
              title
            )}
          </h2>
        </div>
        {action}
      </div>
      {description ? <p className="mt-1 text-xs text-white/45">{description}</p> : null}
    </div>
  );
}
