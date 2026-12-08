# Epiphany

A discovery site for Rwanda: events, places to go, and things to buy. People
find things here and then deal with the business directly over WhatsApp and
mobile money. We do not take payments, hold stock, or book anything.

## Who uses this

Rwandans on cheap Android phones, plus people visiting family. Around 32% of
mobile connections in Rwanda are still 2G, and data costs up to 1,000 RWF per
gigabyte, so page weight spends the user's money. Design for a 360px wide
screen first and treat anything wider as a bonus.

Most users read Kinyarwanda, not English. Adult literacy is 78% Kinyarwanda and
21% English.

## The stack, and why it stays small

Plain HTML, CSS and JavaScript in `site/`. No framework, no build step, no
bundler, no npm packages in the site itself. Two students maintain this between
classes, so anything that needs upkeep is a cost we pay forever.

- `site/en/*.html` and `site/rw/*.html` are the pages, both generated
- `site/css/main.css` is all the styling
- `site/js/app.js` is shared behaviour
- `site/js/api.js` is the API client (not wired up yet, there is no backend)
- `scripts/check-site.mjs` is the check CI runs

Edit the templates and the dictionary, never the generated pages. A change
made directly in `site/en/` or `site/rw/` is overwritten the next time the
generator runs.

## Rules

1. No new dependencies, no framework, no bundler. If a task seems to need one,
   stop and say so instead of adding it.

   One narrow exception: `scripts/` may hold small Node scripts that generate
   files, with no dependencies beyond what Node ships with. That is how the
   language versions of each page are built. A script that stamps out pages is
   fine. A script that pulls in a framework is the thing this rule exists to
   stop. Anything generated is committed, so the site stays a folder of plain
   files that can be served as-is.
2. Under 500 KB total first load per page, images included. Images in WebP,
   and `loading="lazy"` on anything below the fold.
3. Visitors never sign in. Logins exist only for operators posting listings and
   for admins. Any page a visitor might land on must work with no session.
4. Every page exists at its own URL in both languages, `site/en/...` and
   `site/rw/...`, generated from one template and one dictionary. Never swap
   language with JavaScript on a single URL: Google crawls from the USA
   without an `Accept-Language` header, so it would only ever index the
   English version, and Kinyarwanda is the language most of our users read.
   Never redirect by browser language either. Put a visible language link on
   every page and let people choose.

   Every page carries `hreflang` links to its other-language twin.

   Never invent Kinyarwanda you are not sure of. Leave the key untranslated so
   the page falls back to English, and the gap shows up in one file.
5. No keys, tokens, passwords or `.env` values in the repo, ever.
6. Match the patterns already in `main.css` and `app.js` rather than
   introducing a second way of doing the same thing.

## This file versus the other two

This file holds the standing rules for Epiphany. It is committed, so everyone
working on the repo gets it. It is the one to follow, and the one to change
when a rule changes.

`CLAUDE.md` at the repo root belongs to graphify and is local to one machine.
It is in `.git/info/exclude` and graphify rewrites it, so nothing of ours goes
there or it will be lost on the next update.

`.claude/napkin.md` is for things learned the hard way during work: a file that
turns out to be generated, a check that fails for a non-obvious reason, a
helper that looks unused but is called from inline script. Only write to it
when this session actually turned up something like that, and then add the one
line. Do not read, re-sort or rewrite it on a session that learned nothing.

## Before you write code

Read `scripts/check-site.mjs`, `site/css/main.css` and `site/js/app.js` first,
so you follow what is already there.

When you need documentation for a library or an API, pull it with context7
rather than relying on memory.

## Before you finish

1. Run `node scripts/check-site.mjs` and fix anything it reports.
2. Check the page at 360px wide, not just on a desktop window.
3. Create a branch named `sam/<short-name>` and open a pull request. Never push
   to `main`: it is protected and Tobi reviews everything, as do I for his.

## Commit messages

Plain description of what changed. No AI co-author lines, no "Generated with".
A hook in the repo rejects commits that mention Claude, Anthropic or an AI
co-author.
