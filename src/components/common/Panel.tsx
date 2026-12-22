import type { ReactNode } from "react";

type Props = {
  children: ReactNode;
  className?: string;
  label?: string;
};

export function Panel({ children, className = "", label }: Props) {
  return (
    <section
      aria-label={label}
      className={`rounded-xl border border-white/10 bg-white/[0.045] backdrop-blur-xl ${className}`}
    >
      {children}
    </section>
  );
}
