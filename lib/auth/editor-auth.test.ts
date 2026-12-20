import { describe, expect, it } from "vitest";
import { checkEditorAuth, editorAuthResponse } from "./editor-auth";

const basic = (value: string) => `Basic ${Buffer.from(value, "utf8").toString("base64")}`;
const prod = { credentials: "editor:s3cret", production: true };

describe("checkEditorAuth", () => {
  it("accepts the right credentials", () => {
    expect(checkEditorAuth(basic("editor:s3cret"), prod)).toBe("ok");
    expect(checkEditorAuth(basic("editor:s3cret").replace("Basic", "basic"), prod)).toBe("ok");
  });

  it("allows a colon inside the password", () => {
    expect(checkEditorAuth(basic("editor:a:b"), { ...prod, credentials: "editor:a:b" })).toBe("ok");
  });

  it.each([
    ["no header", null],
    ["a wrong password", basic("editor:wrong")],
    ["a wrong user", basic("admin:s3cret")],
    ["a prefix of the password", basic("editor:s3cre")],
    ["a Bearer token", "Bearer editor:s3cret"],
    ["unencoded credentials", "Basic editor:s3cret"],
    ["an empty value", "Basic "],
  ])("rejects %s", (_, header) => {
    expect(checkEditorAuth(header, prod)).toBe("unauthorized");
  });

  it("hides the editor in production when unconfigured", () => {
    expect(checkEditorAuth(basic("a:b"), { credentials: undefined, production: true })).toBe("disabled");
    expect(checkEditorAuth(null, { credentials: "", production: true })).toBe("disabled");
  });

  it("leaves the editor open in development when unconfigured", () => {
    expect(checkEditorAuth(null, { credentials: undefined, production: false })).toBe("ok");
  });

  it.each(["no-colon", ":password", "user:"])("fails closed on malformed credentials %j", (credentials) => {
    expect(checkEditorAuth(basic(credentials), { credentials, production: false })).toBe("disabled");
  });
});

describe("editorAuthResponse", () => {
  it("lets ok through", () => {
    expect(editorAuthResponse("ok")).toBeNull();
  });

  it("asks for Basic credentials on 401", () => {
    const res = editorAuthResponse("unauthorized")!;
    expect(res.status).toBe(401);
    expect(res.headers.get("WWW-Authenticate")).toMatch(/^Basic realm="ClaimSafe editor"/);
  });

  it("returns 404 when disabled, revealing nothing", () => {
    const res = editorAuthResponse("disabled")!;
    expect(res.status).toBe(404);
    expect(res.headers.get("WWW-Authenticate")).toBeNull();
  });
});
