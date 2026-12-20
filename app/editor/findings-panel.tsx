import { countLevels, effectiveLevels } from "@/lib/compliance/summary";
import type { Finding, FindingLevel } from "@/lib/schema";
import { LevelBadge } from "./level-badge";
import { focusRing } from "./ui";

const ORDER: Record<FindingLevel, number> = { block: 0, warn: 1, pass: 2 };
const LAYER_LABEL = { rules: "Rules", ai: "AI review" } as const;

function FindingItem({ finding }: { finding: Finding }) {
  return (
    <li className="flex flex-col gap-1 rounded-md border border-zinc-300 p-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <LevelBadge level={finding.level} />
        {finding.target === "page" ? (
          <span className="font-medium">Whole page</span>
        ) : (
          <a href={`#sentence-${finding.target}`} className={`font-mono font-medium text-blue-700 underline ${focusRing}`}>
            {finding.target}
          </a>
        )}
        <span className="text-zinc-700">· {LAYER_LABEL[finding.layer]}</span>
      </div>
      <p className="leading-6">{finding.reason}</p>
    </li>
  );
}

export function FindingsPanel({ findings }: { findings: Finding[] }) {
  const counts = countLevels(effectiveLevels(findings));
  const flagged = findings.filter((f) => f.level !== "pass").sort((a, b) => ORDER[a.level] - ORDER[b.level]);
  const passed = findings.filter((f) => f.level === "pass");

  return (
    <div className="flex flex-col gap-4">
      <p className="font-medium">
        {counts.block} blocked, {counts.warn} {counts.warn === 1 ? "warning" : "warnings"}, {counts.pass} passed
        <span className="text-zinc-700"> (counted per sentence, plus the whole page)</span>
      </p>
      <p className={counts.block > 0 || counts.warn > 0 ? "text-red-900" : "text-green-900"}>
        {counts.block > 0
          ? "Publishing is blocked: fix every block, then re-check."
          : counts.warn > 0
            ? "No blocks. Every warning needs a human decision before publishing."
            : "Everything passes."}
      </p>

      {flagged.length > 0 && (
        <ul className="flex flex-col gap-2" aria-label="Flagged findings">
          {flagged.map((f, i) => (
            <FindingItem key={`${f.layer}-${f.target}-${i}`} finding={f} />
          ))}
        </ul>
      )}

      {passed.length > 0 && (
        <details>
          <summary className={`cursor-pointer font-medium ${focusRing}`}>Passed checks ({passed.length})</summary>
          <ul className="mt-2 flex flex-col gap-2">
            {passed.map((f, i) => (
              <FindingItem key={`${f.layer}-${f.target}-${i}`} finding={f} />
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
