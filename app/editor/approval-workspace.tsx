"use client";

import { useState } from "react";
import { applyApprovedWording, deleteSentence, insertSafetyInfo, updateSentence, type EditResult } from "@/lib/approval/edits";
import { isDismissalCurrent, targetText } from "@/lib/approval/gate";
import { effectiveLevels } from "@/lib/compliance/summary";
import { DismissalSchema, type ClaimsLibrary, type Dismissal, type Draft, type DraftSentence, type Finding } from "@/lib/schema";
import { FindingItem, FindingsList } from "./findings-panel";
import { LevelBadge } from "./level-badge";
import { buttonPrimary, buttonSecondary, input } from "./ui";

type Props = {
  draft: Draft;
  findings: Finding[];
  /** Text of each target when it was last checked; a different text means "not checked". */
  checkedDraft: Draft;
  dismissals: Dismissal[];
  library: ClaimsLibrary;
  onChange: (draft: Draft, announcement: string) => void;
  onDismiss: (dismissal: Dismissal) => void;
  onUndoDismiss: (target: string) => void;
};

const smallButton = (base: string) => `${base} px-3 py-1 text-sm`;

/** "Keep as is" with a required note: the only way to resolve a warning without editing. */
function KeepAsIs({ target, text, onDismiss }: { target: string; text: string; onDismiss: (d: Dismissal) => void }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const id = `keep-${target}`;

  if (!open) {
    return (
      <button type="button" className={smallButton(buttonSecondary)} onClick={() => setOpen(true)}>
        Keep as is…
      </button>
    );
  }
  return (
    <div className="flex w-full flex-col gap-2 rounded-md border border-amber-800 bg-amber-50 p-3">
      <label htmlFor={id} className="text-sm font-medium">
        Why keep this copy? (required, recorded)
      </label>
      <textarea
        id={id}
        rows={2}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        className={input}
      />
      {error && (
        <p id={`${id}-error`} className="text-sm text-red-700">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <button
          type="button"
          className={smallButton(buttonPrimary)}
          onClick={() => {
            const parsed = DismissalSchema.safeParse({ target, text, note });
            if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? "Invalid note.");
            onDismiss(parsed.data);
          }}
        >
          Keep and record note
        </button>
        <button type="button" className={smallButton(buttonSecondary)} onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </div>
  );
}

function SentenceEditor({
  sentence,
  library,
  onSave,
  onCancel,
}: {
  sentence: DraftSentence;
  library: ClaimsLibrary;
  onSave: (change: { text: string; claimId: string | null }) => string | null;
  onCancel: () => void;
}) {
  const [text, setText] = useState(sentence.text);
  const [claimId, setClaimId] = useState(sentence.claimId ?? "");
  const [error, setError] = useState<string | null>(null);
  const id = `edit-${sentence.id}`;
  return (
    <div className="flex w-full flex-col gap-2">
      <label htmlFor={`${id}-text`} className="text-sm font-medium">
        Text of {sentence.id}
      </label>
      <textarea
        id={`${id}-text`}
        rows={3}
        value={text}
        onChange={(e) => setText(e.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        className={input}
      />
      <label htmlFor={`${id}-claim`} className="text-sm font-medium">
        Claim it relies on
      </label>
      <select id={`${id}-claim`} value={claimId} onChange={(e) => setClaimId(e.target.value)} className={input}>
        <option value="">None (makes no medical claim)</option>
        {library.claims.map((c) => (
          <option key={c.claimId} value={c.claimId}>
            {c.claimId}: {c.text}
          </option>
        ))}
      </select>
      {error && (
        <p id={`${id}-error`} className="text-sm text-red-700">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <button
          type="button"
          className={smallButton(buttonPrimary)}
          onClick={() => setError(onSave({ text, claimId: claimId || null }))}
        >
          Save
        </button>
        <button type="button" className={smallButton(buttonSecondary)} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}

export function ApprovalWorkspace({ draft, findings, checkedDraft, dismissals, library, onChange, onDismiss, onUndoDismiss }: Props) {
  const [editing, setEditing] = useState<string | null>(null);
  const [actionError, setActionError] = useState<{ target: string; message: string } | null>(null);
  const levels = effectiveLevels(findings);

  const apply = (target: string, result: EditResult, announcement: string): string | null => {
    if (!result.ok) {
      setActionError({ target, message: result.error });
      return result.error;
    }
    setActionError(null);
    setEditing(null);
    onChange(result.draft, announcement);
    return null;
  };

  const isUnchecked = (target: string) => targetText(draft, target) !== targetText(checkedDraft, target);
  const dismissalFor = (target: string) => dismissals.find((d) => d.target === target && isDismissalCurrent(draft, d));

  const renderStatus = (target: string) => {
    if (isUnchecked(target)) {
      return <span className="rounded border border-zinc-500 px-1.5 text-xs font-semibold text-zinc-700">Edited, not checked</span>;
    }
    return levels[target] ? <LevelBadge level={levels[target]} /> : null;
  };

  /** Findings for a target from the last check, or nothing if it changed since. */
  const renderFindings = (target: string) => {
    if (isUnchecked(target)) return null;
    const flagged = findings.filter((f) => f.target === target && f.level !== "pass");
    if (flagged.length === 0) return null;
    return (
      <ul className="flex flex-col gap-2">
        {flagged.map((f, i) => (
          <FindingItem key={i} finding={f} showTarget={false} />
        ))}
      </ul>
    );
  };

  const renderResolution = (target: string) => {
    const dismissal = dismissalFor(target);
    if (dismissal) {
      return (
        <div className="flex flex-wrap items-center gap-2 rounded-md bg-zinc-100 p-2 text-sm">
          <span>
            <span className="font-medium">Kept as is.</span> Note: {dismissal.note}
          </span>
          <button type="button" className={smallButton(buttonSecondary)} onClick={() => onUndoDismiss(target)}>
            Undo<span className="sr-only"> keep as is for {target === "page" ? "the page" : target}</span>
          </button>
        </div>
      );
    }
    if (!isUnchecked(target) && levels[target] === "warn") {
      return <KeepAsIs key={target} target={target} text={targetText(draft, target) ?? ""} onDismiss={onDismiss} />;
    }
    return null;
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[3fr_2fr]">
      <div className="flex flex-col gap-6">
        <article id="approval-page" className="flex scroll-mt-6 flex-col gap-3 rounded-lg border border-zinc-300 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-lg font-semibold">Whole page</h3>
            {renderStatus("page")}
          </div>
          <p>
            <span className="text-sm font-medium text-zinc-700">Title: </span>
            <span className="font-semibold">{draft.title}</span>
          </p>
          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium text-zinc-700">Important safety information</span>
            <p className={draft.safetyInfo ? "leading-7" : "text-zinc-700 italic"}>{draft.safetyInfo || "None."}</p>
            {draft.safetyInfo !== library.safetyInfoTemplate && (
              <div>
                <button
                  type="button"
                  className={smallButton(buttonSecondary)}
                  onClick={() => onChange(insertSafetyInfo(draft, library), "Standard safety information inserted.")}
                >
                  Insert standard safety information
                </button>
              </div>
            )}
          </div>
          {renderFindings("page")}
          {renderResolution("page")}
        </article>

        {draft.sections.map((section, i) => (
          <section key={`${i}-${section.heading}`} className="flex flex-col gap-3">
            <h3 className="text-lg font-semibold text-teal-900">{section.heading}</h3>
            <ol className="flex flex-col gap-3">
              {section.sentences.map((sentence) => {
                const claim = library.claims.find((c) => c.claimId === sentence.claimId);
                return (
                  <li
                    key={sentence.id}
                    id={`approve-${sentence.id}`}
                    className="flex scroll-mt-6 flex-col gap-2 rounded-lg border border-zinc-300 p-3"
                  >
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <span className="font-mono text-zinc-700">{sentence.id}</span>
                      <span className={sentence.claimId ? "rounded bg-teal-100 px-1.5 font-medium text-teal-900" : "rounded border border-amber-800 px-1.5 font-medium text-amber-900"}>
                        {sentence.claimId ? <><span className="sr-only">Claim </span>{sentence.claimId}</> : "Untagged"}
                      </span>
                      {renderStatus(sentence.id)}
                    </div>

                    {editing === sentence.id ? (
                      <SentenceEditor
                        sentence={sentence}
                        library={library}
                        onCancel={() => setEditing(null)}
                        onSave={(change) => apply(sentence.id, updateSentence(draft, sentence.id, change), `${sentence.id} updated.`)}
                      />
                    ) : (
                      <>
                        <p className="leading-7">{sentence.text}</p>
                        {renderFindings(sentence.id)}
                        <div className="flex flex-wrap gap-2">
                          {claim && claim.text !== sentence.text && (
                            <button
                              type="button"
                              className={smallButton(buttonSecondary)}
                              onClick={() =>
                                apply(sentence.id, applyApprovedWording(draft, sentence.id, library), `${sentence.id} now uses the approved wording of ${claim.claimId}.`)
                              }
                            >
                              Use approved wording<span className="sr-only"> for {sentence.id}</span>
                            </button>
                          )}
                          <button type="button" className={smallButton(buttonSecondary)} onClick={() => setEditing(sentence.id)}>
                            Edit<span className="sr-only"> {sentence.id}</span>
                          </button>
                          <button
                            type="button"
                            className={smallButton(buttonSecondary)}
                            onClick={() => apply(sentence.id, deleteSentence(draft, sentence.id), `${sentence.id} deleted.`)}
                          >
                            Delete<span className="sr-only"> {sentence.id}</span>
                          </button>
                        </div>
                        {renderResolution(sentence.id)}
                        {actionError?.target === sentence.id && <p className="text-sm text-red-700">{actionError.message}</p>}
                      </>
                    )}
                  </li>
                );
              })}
            </ol>
          </section>
        ))}
      </div>

      <aside aria-labelledby="findings-heading" className="flex flex-col gap-3 lg:sticky lg:top-4 lg:self-start">
        <h3 id="findings-heading" className="text-lg font-semibold">
          Findings from the last check
        </h3>
        <FindingsList findings={findings} />
      </aside>
    </div>
  );
}
