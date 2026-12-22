// The Content-Security-Policy in vercel.json allows index.html's inline theme
// script by its sha256 hash. Editing that script without updating the hash would
// block it (once enforced) and flash the wrong theme. Run with: npm test (from web/).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const html = read("../index.html").replace(/\r\n/g, "\n");
const headers = JSON.parse(read("../vercel.json")).headers.flatMap((h) => h.headers);
const csp = headers.find((h) => /^content-security-policy(-report-only)?$/i.test(h.key))?.value ?? "";
const directive = (name) => csp.split(";").map((d) => d.trim()).find((d) => d.startsWith(name + " ")) ?? "";

test("vercel.json sends a CSP", () => assert.ok(csp.length > 0));

test("every inline script in index.html is allowed by hash, and no others", () => {
  const inline = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(
    (m) => `'sha256-${createHash("sha256").update(m[1], "utf8").digest("base64")}'`,
  );
  const allowed = directive("script-src").match(/'sha256-[^']+'/g) ?? [];
  assert.deepEqual(allowed.sort(), inline.sort());
});

test("scripts never get unsafe-inline or unsafe-eval", () => {
  assert.doesNotMatch(directive("script-src"), /unsafe-(inline|eval)/);
});
