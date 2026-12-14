
# Epiphany

A discovery site for Rwanda: events, places to go, and things to buy. People
find something here, then deal with the business directly over WhatsApp and
mobile money. Epiphany does not take payments, hold stock or book anything.

## Who uses this

Rwandans on cheap Android phones, plus people visiting family. Around 32% of
mobile connections in Rwanda are still 2G, and data costs up to 1,000 RWF per
gigabyte, so page weight spends the reader's money. Design for a 360px wide
screen first and treat anything wider as a bonus.

Most readers read Kinyarwanda, not English: adult literacy is 78% Kinyarwanda
and 21% English.

## The repo

```
web/         the app. React, Vite, TypeScript, Tailwind, shadcn/ui, Supabase.
             One codebase, two builds: `build` is the public app,
             `build:admin` is the admin panel.
scraper/     Node script that reads public event pages with an AI provider
             (xAI by default) and pushes candidates to Supabase.
supabase/    schema and migrations.
content/     real photos as WebP with 640px variants, plus the lists of
             events to verify and makers to contact.
scripts/     check-site.mjs, which CI runs.
site/        RETIRED. The old plain-HTML build. Do not add to it, do not fix
             it, and do not copy patterns from it. It is kept only until
             someone deletes it.
```

`web/` is the real app. Anything you build goes there.

## Rules

1. **Dependencies are judged by where they run.** Anything the browser
   downloads is paid for by a reader on metered data, so a new runtime
   dependency in `web/` needs a reason you can say out loud. Anything that runs
   at build time, in CI, in `scraper/`, or on a server costs the reader
   nothing: use what you need there.

   The real cost of a dependency is upkeep, not page weight. Two people
   maintain this between classes, so every library is something that breaks
   during exams.
2. **Under 500 KB total first load per route, images included.** Images in
   WebP, `loading="lazy"` below the fold, and served at the size they are
   displayed. A 1600px photo scaled down in the browser still charges the
   reader for 1600px. CI does not measure this yet, so measure it yourself.
3. **Visitors never sign in.** Logins exist for operators posting listings and
   for admins. Any route a visitor can land on must work with no session.
4. **Kinyarwanda and English.** Not built yet. When it is, each language gets
   its own URL with `hreflang` between them: Google crawls from the USA without
   an `Accept-Language` header, so a language swapped in JavaScript on one URL
   leaves the Kinyarwanda version unindexed, and Kinyarwanda is what most
   readers read. Never auto-redirect by browser language. Never invent
   Kinyarwanda you are not sure of; leave it untranslated and let it fall back.
5. **No keys, tokens, passwords or `.env` values in the repo, ever.**
   `SUPABASE_SERVICE_ROLE_KEY` bypasses row level security, so it belongs in
   `scraper/` and on the server, never in anything with a `VITE_` prefix, which
   is bundled into the browser.
6. **Follow the design system.** Colour, type, spacing, radius, shadow and
   motion are decided there, not per component. Pick from the scale; do not
   invent a value. The tokens live in `web/src/index.css` as HSL triplets that
   `tailwind.config.ts` reads, so use the Tailwind names (`bg-card`,
   `text-muted-foreground`, `bg-gold`) rather than raw colours.

   Three rules that are easy to break:

   - Gold is a fill, never a text colour. Gold on white is 1.80:1. Its label is
     always `gold-foreground`, the dark ink, in both themes.
   - Everything you tap directly is a pill: buttons, chips. Cards are
     `rounded-lg`, 12px. If it is a surface it has a corner; if it is a control
     it is a pill.
   - Nothing below 12px. The old build had 9px and 10px text.
7. **Every listing leads with what it costs and how far it is.** Price, then
   place or distance, as time rather than kilometres: `RWF 15,000 · 2h 30 from Kigali`. Where there is no price, write `Free`. A card without a cost line
   is not finished. This is the one thing that makes Epiphany different from
   every other listings site, and it comes from the research: people are not
   staying away because the ticket is dear, they are staying away because
   nobody tells them what the day costs.
8. **Match what is there.** `web/src/lib` and `web/src/components/ui` already
   have a way of doing most things. Use it rather than adding a second one.

## This file versus the other two

This file holds the standing rules. It is committed, so everyone gets it, and
it is the one to change when a rule changes.

`CLAUDE.md` at the repo root belongs to graphify and is local to one machine.
It is in `.git/info/exclude` and graphify rewrites it, so nothing of ours goes
there or it is lost on the next update.

`.claude/napkin.md` is for things learned the hard way: a file that turns out
to be generated, a check that fails for a non-obvious reason, a helper that
looks unused but is called from somewhere surprising. Write to it only when a
session actually turned one up, and then add the one line. Do not read, re-sort
or rewrite it on a session that learned nothing.

## Before you write code

Read `web/src/index.css`, `web/tailwind.config.ts` and whatever is already in
`web/src/components/ui` for the thing you are building.

When you need documentation for a library or an API, pull it with context7
rather than relying on memory.

## Before you finish

1. `cd web && npm run build` and `npm run build:admin`. Both must pass, and
   `build` runs the type check.
2. `npm run lint`.
3. `node scripts/check-site.mjs` from the repo root.
4. Look at the route at 360px wide, not just in a desktop window.
5. Branch as `sam/<short-name>`, open a pull request. Never push to `main`: it
   is protected and each of us reviews the other.

## Commit messages

Plain description of what changed. No AI co-author lines, no "Generated with".
A hook rejects any commit message mentioning Claude, Anthropic or an AI
co-author.
