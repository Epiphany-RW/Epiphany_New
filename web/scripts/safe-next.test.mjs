// Tests for safeNext (src/lib/safe-next.ts), the post-login redirect check.
// Run with: npm test (from web/). Plain node:test so it works on Node 20 in CI:
// the TypeScript file is transpiled in memory with the project's own compiler.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

const src = readFileSync(new URL("../src/lib/safe-next.ts", import.meta.url), "utf8");
const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 } }).outputText;
const { safeNext } = await import("data:text/javascript;base64," + Buffer.from(js).toString("base64"));

const ORIGIN = "https://epiphany-rw.vercel.app";
const check = (next) => safeNext(next, ORIGIN);
/** What the page gets from ?next=<raw> after the query string is decoded. */
const fromQuery = (raw) => check(new URLSearchParams("next=" + raw).get("next"));

test("keeps normal in-app paths, with query and hash", () => {
  assert.equal(check("/home"), "/home");
  assert.equal(check("/listing/abc-123?book=1"), "/listing/abc-123?book=1");
  assert.equal(check("/explore?type=event&q=kigali%20jazz"), "/explore?type=event&q=kigali%20jazz");
  assert.equal(check("/trip#day-2"), "/trip#day-2");
  assert.equal(check("/admin/listings?status=pending"), "/admin/listings?status=pending");
  assert.equal(fromQuery(encodeURIComponent("/map?type=event")), "/map?type=event");
});

test("rejects empty and missing values", () => {
  for (const v of [null, undefined, "", " "]) assert.equal(check(v), null, JSON.stringify(v));
});

test("rejects other sites and schemes", () => {
  for (const v of [
    "//evil.com", "///evil.com", "https://evil.com", "http://evil.com/home", "HTTPS://evil.com",
    "javascript:alert(1)", "JaVaScRiPt:alert(1)", "data:text/html,hi", "evil.com", "home",
    "/\\evil.com", "\\\\evil.com", "/\\/evil.com", "\\/evil.com",
  ]) assert.equal(check(v), null, v);
});

test("rejects control characters (tab, newline, CR, NUL, DEL)", () => {
  for (const v of ["/\t/evil.com", "/\n/evil.com", "/\r/evil.com", "\t//evil.com", "/\u0000/evil.com", "/home\u007f", "/\t\\evil.com", "/home\n"]) {
    assert.equal(check(v), null, JSON.stringify(v));
  }
});

test("rejects encoded forms once the query string is decoded", () => {
  for (const raw of ["/%09/evil.com", "%2F%2Fevil.com", "/%0A/evil.com", "/%0D/evil.com", "/%5Cevil.com", "%2F%5Cevil.com", "https%3A%2F%2Fevil.com", "javascript%3Aalert(1)", "/%00/evil.com"]) {
    assert.equal(fromQuery(raw), null, raw);
  }
});

test("double-encoded values stay on this site", () => {
  // "/%2509/evil.com" decodes once to "/%09/evil.com": a harmless path here, never another host.
  const out = fromQuery("/%2509/evil.com");
  assert.ok(out === null || new URL(out, ORIGIN).origin === ORIGIN, String(out));
  assert.ok(out === null || !out.startsWith("//"), String(out));
});

test("rejects paths that normalise to a protocol-relative address", () => {
  for (const v of ["/.//evil.com", "/a/..//evil.com", "/./\u0000"]) assert.equal(check(v), null, v);
});

test("never sends people back to the sign-in page", () => {
  for (const v of ["/login", "/login?next=/home", "/./login", "/a/../login"]) assert.equal(check(v), null, v);
});
