import { diffDrafts } from "@/lib/approval/diff";
import type { Draft } from "@/lib/schema";

/** What the human changed in the AI draft. */
export function DiffView({ original, current }: { original: Draft; current: Draft }) {
  const diff = diffDrafts(original, current);
  if (diff.sentences.length === 0 && !diff.safetyInfo) {
    return <p className="text-zinc-700">No changes to the AI draft yet.</p>;
  }
  return (
    <ul className="flex flex-col gap-3">
      {diff.sentences.map((change) => (
        <li key={change.id} className="flex flex-col gap-1 rounded-md border border-zinc-300 p-3">
          <p className="text-sm font-medium">
            <span className="font-mono">{change.id}</span>{" "}
            {change.kind === "changed" ? "changed" : change.kind === "removed" ? "deleted" : "added"}
            {change.kind === "changed" && change.claimBefore !== change.claimAfter && (
              <span className="text-zinc-700">
                {" "}
                (claim {change.claimBefore ?? "none"} → {change.claimAfter ?? "none"})
              </span>
            )}
          </p>
          {"before" in change && (
            <p>
              <span className="sr-only">Before: </span>
              <del className="bg-red-50 text-red-900">{change.before}</del>
            </p>
          )}
          {change.kind !== "removed" && (
            <p>
              <span className="sr-only">After: </span>
              <ins className="bg-green-50 text-green-900 no-underline">{change.after}</ins>
            </p>
          )}
        </li>
      ))}
      {diff.safetyInfo && (
        <li className="flex flex-col gap-1 rounded-md border border-zinc-300 p-3">
          <p className="text-sm font-medium">Safety information {diff.safetyInfo.before ? "changed" : "added"}</p>
          {diff.safetyInfo.before && (
            <p>
              <span className="sr-only">Before: </span>
              <del className="bg-red-50 text-red-900">{diff.safetyInfo.before}</del>
            </p>
          )}
          {diff.safetyInfo.after && (
            <p>
              <span className="sr-only">After: </span>
              <ins className="bg-green-50 text-green-900 no-underline">{diff.safetyInfo.after}</ins>
            </p>
          )}
        </li>
      )}
    </ul>
  );
}
