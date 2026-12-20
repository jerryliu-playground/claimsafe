import type { FindingLevel } from "@/lib/schema";

const STYLES: Record<FindingLevel, { label: string; symbol: string; className: string }> = {
  block: { label: "Block", symbol: "✕", className: "border-red-800 bg-red-50 text-red-900" },
  warn: { label: "Warn", symbol: "!", className: "border-amber-800 bg-amber-50 text-amber-900" },
  pass: { label: "Pass", symbol: "✓", className: "border-green-800 bg-green-50 text-green-900" },
};

/** Level shown as text and symbol, not colour alone. */
export function LevelBadge({ level, className = "" }: { level: FindingLevel; className?: string }) {
  const style = STYLES[level];
  return (
    <span
      className={`inline-flex items-center gap-1 rounded border px-1.5 text-xs font-semibold whitespace-nowrap ${style.className} ${className}`}
    >
      <span aria-hidden="true">{style.symbol}</span>
      {style.label}
    </span>
  );
}
