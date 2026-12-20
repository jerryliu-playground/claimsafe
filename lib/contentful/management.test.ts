import { describe, expect, it } from "vitest";
import { describeContentfulError, isPublishedAndClean, isSubset, readManagementEnv } from "./management";

describe("describeContentfulError", () => {
  it("keeps status, request line and message, and drops headers", () => {
    const err = new Error(
      JSON.stringify({
        status: 422,
        message: "Validation error",
        details: { errors: [{ name: "required" }] },
        request: { method: "put", url: "/spaces/x/entries/page-lumiprex", headers: { Authorization: "Bearer CFPAT-secret-123" } },
      }),
    );
    err.name = "ValidationFailed";
    const text = describeContentfulError(err);
    expect(text).toBe('ValidationFailed: HTTP 422 — PUT /spaces/x/entries/page-lumiprex — Validation error — {"errors":[{"name":"required"}]}');
    expect(text).not.toContain("CFPAT");
  });

  it("passes through a plain message", () => {
    expect(describeContentfulError(new Error("socket hang up"))).toBe("Error: socket hang up");
    expect(describeContentfulError("nope")).toBe("Unknown error");
  });
});

describe("readManagementEnv", () => {
  it("names missing variables and defaults the environment", () => {
    expect(readManagementEnv({})).toEqual({ ok: false, missing: ["CONTENTFUL_SPACE_ID", "CONTENTFUL_MANAGEMENT_TOKEN"] });
    expect(readManagementEnv({ CONTENTFUL_SPACE_ID: "s", CONTENTFUL_MANAGEMENT_TOKEN: "t" })).toEqual({
      ok: true,
      env: { CONTENTFUL_SPACE_ID: "s", CONTENTFUL_ENVIRONMENT: "master", CONTENTFUL_MANAGEMENT_TOKEN: "t" },
    });
  });
});

describe("change detection", () => {
  it("isPublishedAndClean", () => {
    expect(isPublishedAndClean({ version: 5, publishedVersion: 4 })).toBe(true);
    expect(isPublishedAndClean({ version: 6, publishedVersion: 4 })).toBe(false);
    expect(isPublishedAndClean({ version: 1 })).toBe(false);
  });

  it("isSubset compares nested values and array order", () => {
    expect(isSubset({ a: { "en-US": [1, 2] } }, { a: { "en-US": [1, 2] }, b: 1 })).toBe(true);
    expect(isSubset({ a: [1, 2] }, { a: [2, 1] })).toBe(false);
    expect(isSubset({ a: "x" }, { a: "y" })).toBe(false);
  });
});
