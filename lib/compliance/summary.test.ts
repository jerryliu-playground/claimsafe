import { describe, expect, it } from "vitest";
import type { Finding } from "@/lib/schema";
import { countLevels, effectiveLevels } from "./summary";

const f = (target: string, level: Finding["level"], layer: Finding["layer"] = "rules"): Finding => ({
  target,
  level,
  layer,
  codes: level === "pass" ? [] : ["BANNED_TERM"],
  reason: "r",
});

describe("effectiveLevels", () => {
  it("takes the most severe finding per target across layers (SPEC §6 Step 4)", () => {
    const levels = effectiveLevels([
      f("s1", "pass"),
      f("s3", "block"),
      f("s6", "pass"),
      f("page", "block"),
      f("s6", "warn", "ai"),
      f("s3", "warn", "ai"),
    ]);
    expect(levels).toEqual({ s1: "pass", s3: "block", s6: "warn", page: "block" });
  });

  it("an AI pass can never downgrade a rules block", () => {
    expect(effectiveLevels([f("s4", "block"), f("s4", "pass", "ai")])).toEqual({ s4: "block" });
  });
});

describe("countLevels", () => {
  it("counts targets per level", () => {
    expect(countLevels({ s1: "pass", s2: "pass", s3: "block", s6: "warn", page: "block" })).toEqual({ pass: 2, warn: 1, block: 2 });
    expect(countLevels({})).toEqual({ pass: 0, warn: 0, block: 0 });
  });
});
