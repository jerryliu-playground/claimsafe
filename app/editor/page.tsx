import type { Metadata } from "next";
import briefJson from "@/seed/brief-lumiprex-home.json";
import sampleDraftJson from "@/seed/draft-lumiprex-step3.json";
import { getClaimsLibrary } from "@/lib/compliance/library";
import { BriefSchema, DraftSchema } from "@/lib/schema";
import { Editor } from "./editor";

/** The compliance check Server Action includes an AI review call (up to ~30 s). */
export const maxDuration = 60;

export const metadata: Metadata = {
  title: "Editor | ClaimSafe (fictional demo)",
  description: "Internal editor: brief, AI draft, compliance check, approval, publish.",
  robots: { index: false, follow: false },
};

const DEMO_NOTICE = "Demo project. Lumiprex and Northvale Pharma are fictional, as are all claims and study references.";

export default function EditorPage() {
  const initialBrief = BriefSchema.parse(briefJson);
  const sampleDraft = DraftSchema.parse(sampleDraftJson);

  return (
    <div className="flex flex-1 flex-col bg-white text-zinc-900">
      <header className="border-b border-zinc-200 bg-zinc-50">
        <div className="mx-auto flex w-full max-w-4xl flex-col gap-1 px-6 py-6">
          <p className="text-sm font-medium text-zinc-700">ClaimSafe · internal tool</p>
          <h1 className="text-2xl font-semibold tracking-tight">Lumiprex content editor</h1>
          <p className="text-zinc-700">AI drafts. Rules check. Humans decide.</p>
        </div>
      </header>

      <main className="mx-auto w-full max-w-4xl flex-1 px-6 py-10">
        <Editor initialBrief={initialBrief} sampleDraft={sampleDraft} library={getClaimsLibrary()} />
      </main>

      <footer className="border-t border-zinc-200">
        <p className="mx-auto w-full max-w-4xl px-6 py-6 text-sm text-zinc-700">{DEMO_NOTICE}</p>
      </footer>
    </div>
  );
}
