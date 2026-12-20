import { describe, expect, it } from "vitest";
import seedBrief from "@/seed/brief-lumiprex-home.json";
import { BriefSchema } from "./brief";

const valid = {
  product: "Lumiprex",
  page: "Brand home page",
  audience: "Adults living with migraine",
  tone: "Warm, plain language",
  keyMessages: ["Fewer migraine days"],
};

describe("BriefSchema", () => {
  it("parses the seed brief", () => {
    const brief = BriefSchema.parse(seedBrief);
    expect(brief.keyMessages).toHaveLength(3);
    expect(brief).not.toHaveProperty("_note");
  });

  it("trims fields", () => {
    expect(BriefSchema.parse({ ...valid, tone: "  Warm  " }).tone).toBe("Warm");
  });

  it.each([
    ["another product", { product: "Otherdrug" }],
    ["a blank audience", { audience: "   " }],
    ["a missing tone", { tone: undefined }],
    ["no key messages", { keyMessages: [] }],
    ["six key messages", { keyMessages: ["a", "b", "c", "d", "e", "f"] }],
    ["a blank key message", { keyMessages: ["Fewer migraine days", " "] }],
    ["an over-long page name", { page: "x".repeat(121) }],
  ])("rejects %s", (_, override) => {
    expect(BriefSchema.safeParse({ ...valid, ...override }).success).toBe(false);
  });
});
