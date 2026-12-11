import { test } from "node:test";
import assert from "node:assert/strict";
import { parseRobots } from "../src/robots.js";

const TXT = `
User-agent: ClaudeBot
Disallow: /

User-agent: *
Content-Signal: search=yes,ai-train=no,ai-input=no
Crawl-delay: 5
Disallow: /wp-admin/
Disallow: /*?add-to-cart=
Allow: /wp-admin/admin-ajax.php
Disallow: /private$
`;

test("generic UA falls into the * group, not a named bot's group", () => {
  const r = parseRobots(TXT, "EpiphanyBot/0.1");
  assert.equal(r.isAllowed("/events/"), true);
  assert.equal(r.isAllowed("/wp-admin/options.php"), false);
});

test("longest match wins and Allow beats Disallow on a tie", () => {
  const r = parseRobots(TXT, "EpiphanyBot/0.1");
  assert.equal(r.isAllowed("/wp-admin/admin-ajax.php"), true);
});

test("wildcards and $ anchors", () => {
  const r = parseRobots(TXT, "EpiphanyBot/0.1");
  assert.equal(r.isAllowed("/shop/?add-to-cart=12"), false);
  assert.equal(r.isAllowed("/private"), false);
  assert.equal(r.isAllowed("/private/page"), true);
});

test("a group named for our bot takes priority over *", () => {
  const r = parseRobots("User-agent: *\nDisallow:\n\nUser-agent: EpiphanyBot\nDisallow: /", "EpiphanyBot/0.1");
  assert.equal(r.isAllowed("/anything"), false);
});

test("reads crawl-delay and content signals for our group", () => {
  const r = parseRobots(TXT, "EpiphanyBot/0.1");
  assert.equal(r.crawlDelaySec, 5);
  assert.equal(r.contentSignals["ai-input"], "no");
  assert.equal(r.aiInputAllowed, false);
});

test("empty or missing robots.txt allows everything", () => {
  const r = parseRobots("", "EpiphanyBot/0.1");
  assert.equal(r.isAllowed("/x"), true);
  assert.equal(r.aiInputAllowed, true);
});
