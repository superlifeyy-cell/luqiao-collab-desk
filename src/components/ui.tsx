import { clsx } from "clsx";
import type { ButtonHTMLAttributes, ReactNode } from "react";

const styles = {
  primary: "bg-navy text-on-navy hover:bg-navy-2",
  brass: "border border-brass bg-brass-soft text-navy hover:bg-surface",
  ghost: "border border-line bg-surface text-ink hover:border-navy",
  quiet: "bg-transparent text-ink hover:bg-paper",
} as const;

export function Button({
  variant = "ghost",
  className,
  type = "button",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof styles }) {
  return (
    <button
      type={type}
      className={clsx(
        "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-3 text-sm font-medium motion-safe:transition-colors disabled:cursor-not-allowed disabled:opacity-50",
        styles[variant],
        className,
      )}
      {...props}
    />
  );
}

const tones = {
  navy: "bg-navy text-on-navy",
  brass: "border border-brass bg-brass-soft text-brass",
  line: "border border-line bg-surface text-muted",
  ink: "border border-ink bg-surface text-ink",
} as const;

export function Chip({ children, tone = "line" }: { children: ReactNode; tone?: keyof typeof tones }) {
  return (
    <span className={clsx("inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium", tones[tone])}>
      {children}
    </span>
  );
}

export function Field({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <label className="flex flex-col gap-1 text-sm text-ink">
      <span className="text-muted">{label}</span>
      {children}
    </label>
  );
}

export const controlClass =
  "min-h-11 w-full rounded-lg border border-line bg-surface px-3 text-sm text-ink outline-none focus-visible:border-navy";
