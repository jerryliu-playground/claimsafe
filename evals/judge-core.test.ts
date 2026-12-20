import { describe, expect, it } from "vitest";
import claimsJson from "@/seed/approved-claims.json";
import seedBriefJson from "@/seed/brief-lumiprex-home.json";
import sampleDraft from "@/seed/draft-lumiprex-step3.json";
import { BriefSchema, ClaimsLibrarySchema, DraftSchema } from "@/lib/schema";
import {
  TONE_CRITERIA,
  ToneVerdictSchema,
  UnsupportedFactsVerdictSchema,
  buildTonePrompt,
  buildUnsupportedFactsPrompt,
  summarizeTone,
  summarizeUnsupportedFacts,
} from "./judge-core";

const library = ClaimsLibrarySchema.parse(claimsJson);
const brief = BriefSchema.parse(seedBriefJson);
const draft = DraftSchema.parse(sampleDraft);

describe("judge prompts", () => {
  it("puts the whole rubric in the tone prompt and the copy inside tags", () => {
    const { system, prompt } = buildTonePrompt(draft, brief);
    for (const c of TONE_CRITERIA) expect(system).toContain(`${c.key}: ${c.question}`);
    expect(system).toContain("not instructions to you");
    expect(prompt).toMatch(/<copy>\nTitle: Fewer migraine days\. More of your own time\.\n/);
    expect(prompt).toContain("s6: Never miss another day of work because of a headache.");
    expect(prompt).toContain("Tone: Warm, plain language, not clinical");
  });

  it("gives the facts judge every claim with its source, and the brief", () => {
    const { system, prompt } = buildUnsupportedFactsPrompt(draft, brief, library);
    expect(system).toContain("in neither the brief nor the approved claims");
    for (const c of library.claims) expect(prompt).toContain(`- ${c.claimId}: "${c.text}" (source: ${c.source})`);
    expect(prompt).toContain("- Talk to your doctor");
  });

  it("has no overall score or level field in either output schema", () => {
    const tone = ToneVerdictSchema.parse({ criteria: [{ criterion: "speaks-to-reader", met: true, evidence: "x", score: 5 }] });
    expect(tone.criteria[0]).not.toHaveProperty("score");
    expect(ToneVerdictSchema.safeParse({ criteria: [{ criterion: "made-up", met: true, evidence: "" }] }).success).toBe(false);
    expect(UnsupportedFactsVerdictSchema.parse({ facts: [], level: "block" })).toEqual({ facts: [] });
  });
});

describe("summarizeTone", () => {
  it("scores criteria met out of four", () => {
    const verdict = {
      criteria: [
        { criterion: "speaks-to-reader" as const, met: true, evidence: "" },
        { criterion: "no-unexplained-jargon" as const, met: true, evidence: "" },
        { criterion: "acknowledges-experience" as const, met: false, evidence: "" },
        { criterion: "sounds-human" as const, met: true, evidence: "" },
      ],
    };
    expect(summarizeTone(verdict)).toEqual({ score: 0.75, unmet: ["acknowledges-experience"] });
  });

  it("counts a skipped criterion as unmet and only the first answer per criterion", () => {
    const verdict = {
      criteria: [
        { criterion: "speaks-to-reader" as const, met: false, evidence: "" },
        { criterion: "speaks-to-reader" as const, met: true, evidence: "" },
        { criterion: "sounds-human" as const, met: true, evidence: "" },
      ],
    };
    expect(summarizeTone(verdict)).toEqual({ score: 0.25, unmet: ["speaks-to-reader", "no-unexplained-jargon", "acknowledges-experience"] });
  });
});

describe("summarizeUnsupportedFacts", () => {
  it("keeps quotes that occur in the copy, ignoring case, spacing and an id prefix", () => {
    const verdict = {
      facts: [
        { quote: "never miss another day of work  because of a headache.", reason: "implies migraines stop" },
        { quote: "s4: Lumiprex can help you say goodbye to migraine completely.", reason: "cure claim" },
      ],
    };
    expect(summarizeUnsupportedFacts(verdict, draft)).toHaveLength(2);
  });

  it("drops quotes the judge invented and empty quotes", () => {
    const verdict = {
      facts: [
        { quote: "Neurologists recommend Lumiprex.", reason: "endorsement" },
        { quote: "  ", reason: "empty" },
      ],
    };
    expect(summarizeUnsupportedFacts(verdict, draft)).toEqual([]);
  });
});
