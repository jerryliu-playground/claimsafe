import type { Draft } from "@/lib/schema";

/** A draft while it streams in: any field may still be missing. */
export type PartialDraft = {
  title?: string;
  sections?: Array<
    | { heading?: string; sentences?: Array<{ id?: string; text?: string; claimId?: string | null } | undefined> }
    | undefined
  >;
  safetyInfo?: string | null;
};

// Compile-time check: a complete Draft is also a PartialDraft.
const _assignable = (d: Draft): PartialDraft => d;
void _assignable;

function ClaimTag({ claimId }: { claimId: string | null | undefined }) {
  if (claimId === undefined) return null;
  return claimId === null ? (
    <span className="ml-2 inline-block rounded border border-amber-800 px-1.5 text-xs font-medium whitespace-nowrap text-amber-900">
      Untagged
    </span>
  ) : (
    <span className="ml-2 inline-block rounded bg-teal-100 px-1.5 text-xs font-medium whitespace-nowrap text-teal-900">
      <span className="sr-only">Claim </span>
      {claimId}
    </span>
  );
}

export function DraftView({ draft }: { draft: PartialDraft }) {
  return (
    <article className="flex flex-col gap-6 rounded-lg border border-zinc-300 p-5">
      <div className="flex flex-col gap-1">
        <span className="text-sm font-medium text-zinc-700">Title</span>
        <p className="text-xl font-semibold">{draft.title ?? "…"}</p>
      </div>

      {(draft.sections ?? []).map((section, i) =>
        section ? (
          <section key={i} className="flex flex-col gap-2">
            <h3 className="text-lg font-semibold text-teal-900">{section.heading ?? "…"}</h3>
            <ol className="flex flex-col gap-2">
              {(section.sentences ?? []).map((sentence, j) =>
                sentence?.text ? (
                  <li key={sentence.id ?? j} className="leading-7">
                    <span className="mr-2 font-mono text-xs text-zinc-600">{sentence.id}</span>
                    {sentence.text}
                    <ClaimTag claimId={sentence.claimId} />
                  </li>
                ) : null,
              )}
            </ol>
          </section>
        ) : null,
      )}

      <div className="flex flex-col gap-1">
        <span className="text-sm font-medium text-zinc-700">Important safety information</span>
        <p className={draft.safetyInfo ? "leading-7" : "text-zinc-700 italic"}>
          {draft.safetyInfo || "None yet. Inserted from the approved template during approval."}
        </p>
      </div>
    </article>
  );
}
