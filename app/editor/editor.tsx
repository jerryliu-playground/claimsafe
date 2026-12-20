"use client";

import { useObject } from "@ai-sdk/react";
import { useRef, useState } from "react";
import { effectiveLevels } from "@/lib/compliance/summary";
import { DraftSchema, type Brief, type Draft, type Finding } from "@/lib/schema";
import { checkDraftAction } from "./actions";
import { BriefForm } from "./brief-form";
import { DraftView } from "./draft-view";
import { FindingsPanel } from "./findings-panel";
import { buttonSecondary } from "./ui";

type DraftSource = "model" | "sample";
type Failure = { kind: "invalid" } | { kind: "request"; message: string };
type Check =
  | { status: "idle" }
  | { status: "checking" }
  | { status: "done"; findings: Finding[] }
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

const STEPS = ["Brief", "Draft", "Compliance check", "Approval", "Publish"] as const;

export function Editor({ initialBrief, sampleDraft }: { initialBrief: Brief; sampleDraft: Draft }) {
  const [draft, setDraft] = useState<{ value: Draft; source: DraftSource } | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [status, setStatus] = useState("");
  const [lastBrief, setLastBrief] = useState<Brief | null>(null);
  const [check, setCheck] = useState<Check>({ status: "idle" });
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
        setCheck({ status: "done", findings: result.findings });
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

  function resetCheck() {
    checkRun.current++;
    setCheck({ status: "idle" });
  }

  const { object, submit, isLoading, stop, clear } = useObject({
    api: "/api/generate",
    schema: DraftSchema,
    onFinish: ({ object: finished, error }) => {
      if (finished) {
        const sentences = finished.sections.reduce((n, s) => n + s.sentences.length, 0);
        setDraft({ value: finished, source: "model" });
        setStatus(`Draft ready: ${sentences} sentences in ${finished.sections.length} sections.`);
        void runCheck(finished);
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
    resetCheck();
    setFailure(null);
    setStatus("Generating draft…");
    submit(brief);
  }

  function loadSample() {
    clear();
    setFailure(null);
    setDraft({ value: sampleDraft, source: "sample" });
    setStatus("Sample draft loaded (SPEC §6 Step 3). No AI call was made.");
    void runCheck(sampleDraft);
  }

  function cancel() {
    stop();
    clear();
    setStatus("Generation stopped.");
  }

  const currentStep = !draft ? (isLoading ? 1 : 0) : check.status === "done" ? 3 : 2;
  const levels = check.status === "done" ? effectiveLevels(check.findings) : undefined;

  return (
    <div className="flex flex-col gap-10">
      <p role="status" aria-live="polite" className="sr-only">
        {status}
      </p>

      <nav aria-label="Editor steps">
        <ol className="flex flex-wrap gap-2 text-sm">
          {STEPS.map((step, i) => {
            const state = i < currentStep ? "done" : i === currentStep ? "current" : i <= 2 ? "next" : "not available yet";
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
              {draft.source === "sample" ? "Sample draft (SPEC §6 Step 3, deliberately flawed)" : "Generated by AI"}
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
          <DraftView draft={draft.value} levels={levels} />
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
            <button type="button" className={buttonSecondary} onClick={() => void runCheck(draft.value)}>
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
        {check.status === "done" && <FindingsPanel findings={check.findings} />}
      </section>

      {(
        [
          ["step-approval", "4. Approval", "Accept, edit or reject each finding."],
          ["step-publish", "5. Publish", "Publish the approved copy to Contentful."],
        ] as const
      ).map(([id, title, description]) => (
        <section key={id} aria-labelledby={id} className="flex flex-col gap-2 text-zinc-600">
          <h2 id={id} className="text-xl font-semibold">
            {title}
          </h2>
          <p>{description}</p>
          <p className="text-sm">{draft ? "Not built yet." : "Available once there is a draft."}</p>
        </section>
      ))}
    </div>
  );
}
