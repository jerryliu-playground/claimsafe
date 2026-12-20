"use client";

import { useRef, useState, type FormEvent } from "react";
import { BriefSchema, type Brief } from "@/lib/schema";
import { buttonPrimary, buttonSecondary, input } from "./ui";

const MAX_KEY_MESSAGES = 5;

type Errors = Record<string, string>;

/** Field errors keyed by path ("audience", "keyMessages", "keyMessages.1"). */
function validate(brief: Brief): { ok: true; brief: Brief } | { ok: false; errors: Errors } {
  const result = BriefSchema.safeParse(brief);
  if (result.success) return { ok: true, brief: result.data };
  const errors: Errors = {};
  for (const issue of result.error.issues) errors[issue.path.join(".")] ??= issue.message;
  return { ok: false, errors };
}

const idFor = (name: string) => `brief-${name.replace(".", "-")}`;

export function BriefForm({
  initialBrief,
  busy,
  onGenerate,
  onLoadSample,
}: {
  initialBrief: Brief;
  busy: boolean;
  onGenerate: (brief: Brief) => void;
  onLoadSample: () => void;
}) {
  const [brief, setBrief] = useState<Brief>(initialBrief);
  const [errors, setErrors] = useState<Errors>({});
  const formRef = useRef<HTMLFormElement>(null);

  const set = <K extends keyof Brief>(key: K, value: Brief[K]) => setBrief((b) => ({ ...b, [key]: value }));
  const setMessage = (i: number, value: string) =>
    set("keyMessages", brief.keyMessages.map((m, j) => (j === i ? value : m)));

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = validate(brief);
    if (!result.ok) {
      setErrors(result.errors);
      // Move focus to the first invalid field once it is marked.
      requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus());
      return;
    }
    setErrors({});
    onGenerate(result.brief);
  }

  const fieldProps = (name: string) => ({
    id: idFor(name),
    "aria-invalid": errors[name] ? true : undefined,
    "aria-describedby": errors[name] ? `${idFor(name)}-error` : undefined,
  });

  const errorText = (name: string) =>
    errors[name] ? (
      <p id={`${idFor(name)}-error`} className="text-sm text-red-700">
        {errors[name]}
      </p>
    ) : null;

  return (
    <form ref={formRef} onSubmit={handleSubmit} noValidate className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <span className="text-sm font-medium text-zinc-700">Product</span>
        <p className="font-medium">{brief.product}</p>
      </div>

      {(
        [
          ["page", "Page"],
          ["audience", "Audience"],
          ["tone", "Tone"],
        ] as const
      ).map(([name, label]) => (
        <div key={name} className="flex flex-col gap-1">
          <label htmlFor={idFor(name)} className="font-medium">
            {label}
          </label>
          <input
            {...fieldProps(name)}
            type="text"
            value={brief[name]}
            onChange={(e) => set(name, e.target.value)}
            className={input}
          />
          {errorText(name)}
        </div>
      ))}

      <fieldset
        className="flex flex-col gap-3"
        aria-describedby={errors.keyMessages ? `${idFor("keyMessages")}-error` : undefined}
      >
        <legend className="mb-1 font-medium">Key messages (1–{MAX_KEY_MESSAGES})</legend>
        {brief.keyMessages.map((message, i) => {
          const name = `keyMessages.${i}`;
          return (
            <div key={i} className="flex flex-col gap-1">
              <div className="flex gap-2">
                <label htmlFor={idFor(name)} className="sr-only">
                  Key message {i + 1}
                </label>
                <input
                  {...fieldProps(name)}
                  type="text"
                  value={message}
                  onChange={(e) => setMessage(i, e.target.value)}
                  className={input}
                />
                <button
                  type="button"
                  className={buttonSecondary}
                  disabled={brief.keyMessages.length <= 1}
                  onClick={() => set("keyMessages", brief.keyMessages.filter((_, j) => j !== i))}
                >
                  Remove<span className="sr-only"> key message {i + 1}</span>
                </button>
              </div>
              {errorText(name)}
            </div>
          );
        })}
        {errorText("keyMessages")}
        <div>
          <button
            type="button"
            className={buttonSecondary}
            disabled={brief.keyMessages.length >= MAX_KEY_MESSAGES}
            onClick={() => set("keyMessages", [...brief.keyMessages, ""])}
          >
            Add key message
          </button>
        </div>
      </fieldset>

      <div className="flex flex-wrap gap-3">
        <button type="submit" className={buttonPrimary} disabled={busy}>
          {busy ? "Generating…" : "Generate draft"}
        </button>
        <button type="button" className={buttonSecondary} disabled={busy} onClick={onLoadSample}>
          Load sample draft (no AI call)
        </button>
      </div>
    </form>
  );
}
