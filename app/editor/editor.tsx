"use client";

import { useObject } from "@ai-sdk/react";
import { useRef, useState } from "react";
import { isDismissalCurrent, publishGate, type PublishGate } from "@/lib/approval/gate";
import { effectiveLevels } from "@/lib/compliance/summary";
import { DraftSchema, type Brief, type ClaimsLibrary, type Dismissal, type Draft, type Finding } from "@/lib/schema";
import { checkDraftAction, publishDraftAction } from "./actions";
import { ApprovalWorkspace } from "./approval-workspace";
import { BriefForm } from "./brief-form";
import { DiffView } from "./diff-view";
import { DraftView } from "./draft-view";
import { FindingsSummary } from "./findings-panel";
import { buttonPrimary, buttonSecondary } from "./ui";

type DraftSource = "model" | "sample";
type Failure = { kind: "invalid" } | { kind: "request"; message: string };
type Check =
  | { status: "idle" }
  | { status: "checking" }
  | { status: "done"; findings: Finding[]; checkedDraft: Draft }
  | { status: "error"; message: string };
type Publish =
  | { status: "idle" }
  | { status: "publishing" }
  | { status: "published"; created: number; updated: number; unchanged: number }
  | { status: "refused"; reasons: string[] }
  | { status: "error"; message: string };

/** The server answers errors as JSON `{ error }`; useObject puts the body in `message`. */
function requestErrorMessage(error: Error): string {
  try {
    const parsed: unknown = JSON.parse(error.message);
    if (parsed && typeof parsed === "object" && "error" in parsed && typeof parsed.error === "string") {
      return parsed.error;
    }
  } catch {
    // Not JSON (e.g. a network error): fall through.
  }
  return "The request failed. Check your connection and try again.";
}

const sameDraft = (a: Draft, b: Draft) => JSON.stringify(a) === JSON.stringify(b);

const STEPS = ["Brief", "Draft", "Compliance check", "Approval", "Publish"] as const;

export function Editor({
  initialBrief,
  sampleDraft,
  library,
}: {
  initialBrief: Brief;
  sampleDraft: Draft;
  library: ClaimsLibrary;
}) {
  /** The AI draft as generated (or the sample), and the human-edited copy. */
  const [draft, setDraft] = useState<{ original: Draft; current: Draft; source: DraftSource } | null>(null);
  const [dismissals, setDismissals] = useState<Dismissal[]>([]);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [status, setStatus] = useState("");
  const [lastBrief, setLastBrief] = useState<Brief | null>(null);
  const [check, setCheck] = useState<Check>({ status: "idle" });
  const [publish, setPublish] = useState<Publish>({ status: "idle" });
  const checkRun = useRef(0); // ignores results for a draft that has since been replaced

  async function runCheck(value: Draft) {
    const run = ++checkRun.current;
    setCheck({ status: "checking" });
    setStatus("Checking the draft: rules, then AI review…");
    try {
      const result = await checkDraftAction(value);
      if (run !== checkRun.current) return;
      if (result.ok) {
        const levels = Object.values(effectiveLevels(result.findings));
        const blocks = levels.filter((l) => l === "block").length;
        const warns = levels.filter((l) => l === "warn").length;
        setCheck({ status: "done", findings: result.findings, checkedDraft: value });
        setStatus(`Check complete: ${blocks} blocked, ${warns} with warnings.`);
      } else {
        setCheck({ status: "error", message: result.problems ? `${result.error} ${result.problems.join("; ")}` : result.error });
        setStatus("");
      }
    } catch {
      if (run !== checkRun.current) return;
      setCheck({ status: "error", message: "The check could not reach the server. Try again." });
      setStatus("");
    }
  }

  function startDraft(value: Draft, source: DraftSource, announcement: string) {
    setDraft({ original: value, current: value, source });
    setDismissals([]);
    setPublish({ status: "idle" });
    setStatus(announcement);
    void runCheck(value);
  }

  const { object, submit, isLoading, stop, clear } = useObject({
    api: "/api/generate",
    schema: DraftSchema,
    onFinish: ({ object: finished, error }) => {
      if (finished) {
        const sentences = finished.sections.reduce((n, s) => n + s.sentences.length, 0);
        startDraft(finished, "model", `Draft ready: ${sentences} sentences in ${finished.sections.length} sections.`);
      } else if (error) {
        clear();
        setFailure({ kind: "invalid" });
        setStatus("");
      }
    },
    onError: (error) => {
      clear();
      setFailure({ kind: "request", message: requestErrorMessage(error) });
      setStatus("");
    },
  });

  function generate(brief: Brief) {
    setLastBrief(brief);
    setDraft(null);
    setDismissals([]);
    checkRun.current++;
    setCheck({ status: "idle" });
    setFailure(null);
    setStatus("Generating draft…");
    submit(brief);
  }

  function loadSample() {
    clear();
    setFailure(null);
    startDraft(sampleDraft, "sample", "Sample draft loaded (SPEC §6 Step 3). No AI call was made.");
  }

  function cancel() {
    stop();
    clear();
    setStatus("Generation stopped.");
  }

  function editDraft(next: Draft, announcement: string) {
    if (!draft) return;
    setDraft({ ...draft, current: next });
    setPublish({ status: "idle" });
    // A dismissal is tied to the exact text it was made on: edits void it.
    setDismissals((ds) => ds.filter((d) => isDismissalCurrent(next, d)));
    setStatus(`${announcement} Re-check before publishing.`);
  }

  function dismiss(dismissal: Dismissal) {
    setDismissals((ds) => [...ds.filter((d) => d.target !== dismissal.target), dismissal]);
    setStatus(`Kept ${dismissal.target === "page" ? "the page" : dismissal.target} as is; note recorded.`);
  }

  function undoDismiss(target: string) {
    setDismissals((ds) => ds.filter((d) => d.target !== target));
    setStatus(`Keep as is undone for ${target === "page" ? "the page" : target}.`);
  }

  async function publishDraft() {
    if (!draft) return;
    const sent = draft.current;
    setPublish({ status: "publishing" });
    setStatus("Publishing: the server re-checks the copy, then writes to Contentful…");
    try {
      const result = await publishDraftAction({ draft: sent, dismissals });
      if (result.ok) {
        const count = (o: string) => result.outcomes.filter((x) => x.outcome === o).length;
        setPublish({ status: "published", created: count("created"), updated: count("updated"), unchanged: count("unchanged") });
        setStatus("Published to Contentful.");
      } else if (result.code === "BLOCKED") {
        // The server's own re-check wins: show its findings.
        setCheck({ status: "done", findings: result.findings, checkedDraft: sent });
        setPublish({ status: "refused", reasons: result.reasons });
        setStatus("Not published: the server's re-check needs your decision.");
      } else {
        setPublish({ status: "error", message: result.error });
        setStatus("Not published.");
      }
    } catch {
      setPublish({ status: "error", message: "The publish request could not reach the server. Nothing was published." });
      setStatus("Not published.");
    }
  }

  const checked = draft && check.status === "done" && sameDraft(draft.current, check.checkedDraft);
  const gate: PublishGate = !draft
    ? { ok: false, reasons: ["Create a draft first."] }
    : check.status === "checking"
      ? { ok: false, reasons: ["Wait for the compliance check to finish."] }
      : check.status !== "done"
        ? { ok: false, reasons: ["Run the compliance check."] }
        : !checked
          ? { ok: false, reasons: ["The copy changed since the last check: re-check it."] }
          : publishGate(draft.current, check.findings, dismissals);

  const currentStep = !draft ? (isLoading ? 1 : 0) : check.status !== "done" ? 2 : gate.ok ? 4 : 3;

  return (
    <div className="flex flex-col gap-10">
      <p role="status" aria-live="polite" className="sr-only">
        {status}
      </p>

      <nav aria-label="Editor steps">
        <ol className="flex flex-wrap gap-2 text-sm">
          {STEPS.map((step, i) => {
            const state = i < currentStep ? "done" : i === currentStep ? "current" : "next";
            return (
              <li
                key={step}
                aria-current={i === currentStep ? "step" : undefined}
                className={
                  i === currentStep
                    ? "rounded-full bg-blue-700 px-3 py-1 font-medium text-white"
                    : i < currentStep
                      ? "rounded-full bg-teal-100 px-3 py-1 text-teal-900"
                      : "rounded-full border border-zinc-300 px-3 py-1 text-zinc-600"
                }
              >
                {i + 1}. {step}
                <span className="sr-only"> ({state})</span>
              </li>
            );
          })}
        </ol>
      </nav>

      <section aria-labelledby="step-brief" className="flex flex-col gap-4">
        <h2 id="step-brief" className="text-xl font-semibold">
          1. Brief
        </h2>
        <BriefForm initialBrief={initialBrief} busy={isLoading} onGenerate={generate} onLoadSample={loadSample} />
      </section>

      <section aria-labelledby="step-draft" aria-busy={isLoading} className="flex flex-col gap-4">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 id="step-draft" className="text-xl font-semibold">
            2. Draft
          </h2>
          {draft && (
            <p className="text-sm text-zinc-700">
              {draft.source === "sample" ? "Sample draft (SPEC §6 Step 3, deliberately flawed)" : "Generated by AI"}, as
              originally drafted
            </p>
          )}
        </div>

        {isLoading && (
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-zinc-700">Generating… sentences appear as they arrive.</p>
            <button type="button" className={buttonSecondary} onClick={cancel}>
              Stop
            </button>
          </div>
        )}

        {failure && (
          <div role="alert" className="flex flex-col gap-3 rounded-lg border border-red-700 bg-red-50 p-4 text-red-900">
            <p className="font-medium">
              {failure.kind === "invalid"
                ? "The model returned an invalid draft. Nothing was checked or saved."
                : failure.message}
            </p>
            {lastBrief && (
              <div>
                <button type="button" className={buttonSecondary} onClick={() => generate(lastBrief)}>
                  Try again
                </button>
              </div>
            )}
          </div>
        )}

        {draft ? (
          <details>
            <summary className="cursor-pointer font-medium">Show the original draft</summary>
            <div className="mt-3">
              <DraftView draft={draft.original} />
            </div>
          </details>
        ) : isLoading && object ? (
          <DraftView draft={object} />
        ) : (
          !failure && !isLoading && <p className="text-zinc-700">No draft yet. Generate one from the brief, or load the sample.</p>
        )}
      </section>

      <section aria-labelledby="step-check" aria-busy={check.status === "checking"} className="flex flex-col gap-4">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 id="step-check" className="text-xl font-semibold">
            3. Compliance check
          </h2>
          {draft && check.status !== "checking" && (
            <button type="button" className={checked ? buttonSecondary : buttonPrimary} onClick={() => void runCheck(draft.current)}>
              Re-check
            </button>
          )}
        </div>
        {!draft && <p className="text-zinc-600">Rules and AI review findings for each sentence. Available once there is a draft.</p>}
        {check.status === "checking" && <p className="text-zinc-700">Checking: rules, then AI review (a few seconds)…</p>}
        {check.status === "error" && (
          <p role="alert" className="rounded-lg border border-red-700 bg-red-50 p-4 font-medium text-red-900">
            {check.message}
          </p>
        )}
        {check.status === "done" && (
          <>
            {!checked && (
              <p className="rounded-md border border-amber-800 bg-amber-50 p-3 font-medium text-amber-900">
                The copy changed since this check. Re-check before publishing.
              </p>
            )}
            <FindingsSummary findings={check.findings} />
          </>
        )}
      </section>

      <section aria-labelledby="step-approval" className="flex flex-col gap-4">
        <h2 id="step-approval" className="text-xl font-semibold">
          4. Approval
        </h2>
        {draft && check.status === "done" ? (
          <>
            <p className="text-zinc-700">
              For each flag: <strong>accept</strong> the fix (use approved wording, delete), <strong>edit</strong> the
              copy, or <strong>keep it as is</strong> with a note (warnings only; a block must be fixed).
            </p>
            <ApprovalWorkspace
              draft={draft.current}
              findings={check.findings}
              checkedDraft={check.checkedDraft}
              dismissals={dismissals}
              library={library}
              onChange={editDraft}
              onDismiss={dismiss}
              onUndoDismiss={undoDismiss}
            />
            <div className="flex flex-col gap-3">
              <h3 className="text-lg font-semibold">Changes from the AI draft</h3>
              <DiffView original={draft.original} current={draft.current} />
            </div>
          </>
        ) : (
          <p className="text-zinc-600">Accept, edit or reject each finding. Available after the compliance check.</p>
        )}
      </section>

      <section aria-labelledby="step-publish" className="flex flex-col gap-4">
        <h2 id="step-publish" className="text-xl font-semibold">
          5. Publish
        </h2>
        <div className="flex flex-col gap-3">
          <div>
            <button
              type="button"
              className={buttonPrimary}
              disabled={!gate.ok || publish.status === "publishing" || publish.status === "published"}
              aria-describedby="publish-blockers"
              onClick={() => void publishDraft()}
            >
              {publish.status === "publishing" ? "Publishing…" : "Publish to Contentful"}
            </button>
          </div>
          <div id="publish-blockers">
            {publish.status === "published" ? (
              <div role="status" className="flex flex-col gap-1 rounded-lg border border-green-800 bg-green-50 p-4 text-green-900">
                <p className="font-medium">Published to Contentful.</p>
                <p>
                  {publish.created} created, {publish.updated} updated, {publish.unchanged} unchanged. The brand page
                  shows the new copy within about a minute:{" "}
                  <a href="/lumiprex" target="_blank" rel="noreferrer" className="font-medium underline">
                    open /lumiprex
                  </a>
                  .
                </p>
              </div>
            ) : publish.status === "refused" ? (
              <div role="alert" className="flex flex-col gap-1 rounded-lg border border-red-700 bg-red-50 p-4 text-red-900">
                <p className="font-medium">Not published. The server re-checked the copy and needs your decision:</p>
                <ul className="list-disc pl-6">
                  {publish.reasons.map((r) => (
                    <li key={r}>{r}</li>
                  ))}
                </ul>
              </div>
            ) : publish.status === "error" ? (
              <p role="alert" className="rounded-lg border border-red-700 bg-red-50 p-4 font-medium text-red-900">
                {publish.message}
              </p>
            ) : publish.status === "publishing" ? (
              <p className="text-zinc-700">Re-checking on the server, then writing to Contentful (a few seconds)…</p>
            ) : gate.ok ? (
              <p className="text-green-900">
                Ready: no blocks, every warning resolved. The server re-checks before it publishes.
              </p>
            ) : (
              <>
                <p className="font-medium">Publishing is disabled:</p>
                <ul className="list-disc pl-6">
                  {gate.reasons.map((r) => (
                    <li key={r}>{r}</li>
                  ))}
                </ul>
              </>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
