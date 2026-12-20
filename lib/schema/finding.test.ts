import { describe, expect, it } from "vitest";
import { FindingSchema, mostSevere } from "./finding";

const block = {
  target: "s4",
  level: "block",
  layer: "rules",
  codes: ["BANNED_TERM"],
  reason: 'Banned term "completely"',
};

describe("FindingSchema", () => {
  it.each(["pass", "warn", "block"])("accepts level %s", (level) => {
    expect(FindingSchema.safeParse({ ...block, level }).success).toBe(true);
  });

  it.each(["error", "info", "fail", "BLOCK", ""])("rejects level %j", (level) => {
    expect(FindingSchema.safeParse({ ...block, level }).success).toBe(false);
  });

  it("accepts a page finding with a claimId", () => {
    expect(FindingSchema.safeParse({ ...block, target: "page", codes: ["SAFETY_INFO_MISSING"], claimId: "C1" }).success).toBe(true);
  });

  it("accepts a pass finding without codes", () => {
    expect(FindingSchema.safeParse({ ...block, level: "pass", codes: [], reason: "Matches C4" }).success).toBe(true);
  });

  it.each([
    ["a warn without codes", { level: "warn", codes: [] }],
    ["an unknown code", { codes: ["SOMETHING_ELSE"] }],
    ["an unknown layer", { layer: "human" }],
    ["a bad target", { target: "sentence-4" }],
    ["a blank reason", { reason: " " }],
    ["a malformed claimId", { claimId: "4" }],
  ])("rejects %s", (_, override) => {
    expect(FindingSchema.safeParse({ ...block, ...override }).success).toBe(false);
  });
});

describe("mostSevere", () => {
  it("orders block > warn > pass", () => {
    expect(mostSevere([])).toBe("pass");
    expect(mostSevere(["pass", "pass"])).toBe("pass");
    expect(mostSevere(["pass", "warn"])).toBe("warn");
    expect(mostSevere(["warn", "block", "pass"])).toBe("block");
  });
});
