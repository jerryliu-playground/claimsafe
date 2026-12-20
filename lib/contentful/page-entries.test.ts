import { describe, expect, it } from "vitest";
import claimsJson from "@/seed/approved-claims.json";
import sampleDraft from "@/seed/draft-lumiprex-step3.json";
import { applyApprovedWording, deleteSentence, insertSafetyInfo, updateSentence } from "@/lib/approval/edits";
import { BrandPageSchema, ClaimsLibrarySchema, DraftSchema, type Draft } from "@/lib/schema";
import { loadSeed } from "@/seed/load";
import { brandPageEntries, draftToBrandPage, sectionEntryId } from "./page-entries";

const library = ClaimsLibrarySchema.parse(claimsJson);
const step3 = DraftSchema.parse(sampleDraft);
const ok = (r: { ok: true; draft: Draft } | { ok: false; error: string }) => {
  if (!r.ok) throw new Error(r.error);
  return r.draft;
};
function step5(): Draft {
  let d = ok(applyApprovedWording(step3, "s3", library));
  d = ok(deleteSentence(d, "s4"));
  d = ok(updateSentence(d, "s6", { text: "Talk to your doctor about whether Lumiprex is right for you.", claimId: null }));
  return insertSafetyInfo(d, library);
}

describe("draftToBrandPage", () => {
  it("maps the SPEC §6 Step 5 copy to exactly the Step 6 brand page in the seed", () => {
    expect(draftToBrandPage(step5(), "lumiprex")).toEqual(loadSeed().brandPage);
  });

  it("produces a valid BrandPage", () => {
    expect(BrandPageSchema.safeParse(draftToBrandPage(step5(), "lumiprex")).success).toBe(true);
  });

  it("dedupes claims and skips untagged sentences", () => {
    const d: Draft = {
      title: "T",
      sections: [{ heading: "H", sentences: [
        { id: "s1", text: "A.", claimId: "C2" },
        { id: "s2", text: "B.", claimId: null },
        { id: "s3", text: "C.", claimId: "C2" },
        { id: "s4", text: "D.", claimId: "C4" },
      ] }],
      safetyInfo: "  ",
    };
    expect(draftToBrandPage(d, "lumiprex")).toMatchObject({
      sections: [{ heading: "H", body: "A. B. C. D.", claimIds: ["C2", "C4"] }],
      safetyInfo: null,
      status: "published",
    });
  });
});

describe("brandPageEntries", () => {
  const page = loadSeed().brandPage;
  const entries = brandPageEntries(page);

  it("links the page to its sections and each section to claim entries", () => {
    expect(entries.page.id).toBe("page-lumiprex");
    expect(entries.page.values.sections).toEqual(entries.sections.map((s) => ({ sys: { type: "Link", linkType: "Entry", id: s.id } })));
    expect(entries.sections[0].values.claimIds).toEqual(
      ["C4", "C1", "C3"].map((c) => ({ sys: { type: "Link", linkType: "Entry", id: `claim-${c}` } })),
    );
    expect(entries.page.values).toMatchObject({ title: page.title, slug: "lumiprex", status: "published", safetyInfo: page.safetyInfo });
  });

  it("gives sections stable, content-addressed IDs", () => {
    const [first] = page.sections;
    expect(sectionEntryId("lumiprex", first)).toMatch(/^section-lumiprex-[0-9a-f]{12}$/);
    expect(sectionEntryId("lumiprex", first)).toBe(sectionEntryId("lumiprex", { ...first }));
    expect(sectionEntryId("lumiprex", { ...first, body: first.body + " More." })).not.toBe(sectionEntryId("lumiprex", first));
    expect(sectionEntryId("lumiprex", { ...first, claimIds: ["C4"] })).not.toBe(sectionEntryId("lumiprex", first));
    expect(new Set(entries.sections.map((s) => s.id)).size).toBe(entries.sections.length);
  });
});
