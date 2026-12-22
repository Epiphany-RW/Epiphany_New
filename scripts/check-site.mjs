#!/usr/bin/env node
// Epiphany site checks. Zero dependencies: runs with plain Node 18+.
// Used by CI (.github/workflows/ci.yml) and locally: `node scripts/check-site.mjs`
// Fails on: JS syntax errors, broken local links/assets, React/TS/Tailwind
// creeping into the static site (site/), committed .env files or
// secret-looking strings anywhere. The React app in web/ is checked by its
// own build, type check and lint (the "Web app" CI job).
// Warns on: large images (Rwanda is mobile first and data conscious).

import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, dirname, relative, extname, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SKIP_DIRS = new Set(['.git', 'node_modules', '.claude', '.github']);
const IMAGE_WARN_KB = 400;
// The folder the web server serves: site/ if the pages live there, else the repo root.
const WEB_ROOT = existsSync(join(ROOT, 'site', 'index.html')) ? join(ROOT, 'site') : ROOT;

const errors = [];
const warnings = [];
const rel = (p) => relative(ROOT, p).split('\\').join('/');

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

// Only files git tracks (so local .env, caches and build output aren't checked,
// same as CI). Falls back to walking the folder if git isn't available.
function tracked() {
  try {
    const out = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] });
    return out.toString('utf8').split('\0').filter(Boolean)
      .filter((p) => !p.split('/').some((seg) => SKIP_DIRS.has(seg)))
      .map((p) => join(ROOT, p))
      .filter((p) => existsSync(p));
  } catch {
    return null;
  }
}
const files = tracked() ?? walk(ROOT);
// The React app (web/) has its own build, type check and lint in CI (web job).
// The vanilla-only rules below apply to the old static site, not to web/.
const inWebApp = (f) => rel(f).startsWith('web/');
const byExt = (...exts) => files.filter((f) => exts.includes(extname(f).toLowerCase()));

// 1. JavaScript syntax
for (const f of byExt('.js', '.mjs').filter((f) => !inWebApp(f))) {
  try {
    execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' });
  } catch (e) {
    errors.push(`JS syntax error in ${rel(f)}:\n${String(e.stderr || e.message).trim()}`);
  }
}

// 2. Local links and assets in HTML (href/src) and .html references in JS
// Skips external URLs and anything built at runtime from a template (${...})
const isExternal = (u) => /^(https?:|\/\/|mailto:|tel:|data:|javascript:|#)/i.test(u) || u === '' || u.includes('${');
function checkRef(fromFile, url, line) {
  if (isExternal(url)) return;
  const clean = url.split('#')[0].split('?')[0];
  if (!clean) return;
  const target = clean.startsWith('/') ? join(WEB_ROOT, clean) : join(dirname(fromFile), clean);
  if (!existsSync(target)) errors.push(`Broken link in ${rel(fromFile)}:${line} -> "${url}"`);
}
const lineOf = (text, idx) => text.slice(0, idx).split('\n').length;

for (const f of byExt('.html').filter((f) => !inWebApp(f))) {
  const text = readFileSync(f, 'utf8');
  for (const m of text.matchAll(/\b(?:href|src)\s*=\s*["']([^"']+)["']/gi)) {
    checkRef(f, m[1].trim(), lineOf(text, m.index));
  }
  // 3. Stack rule: vanilla only
  if (/<script[^>]+src=["'][^"']*(react|tailwind|vue|angular)[^"']*["']/i.test(text)) {
    errors.push(`${rel(f)} loads React/Tailwind/another framework. Epiphany is vanilla HTML/CSS/JS only.`);
  }
}
for (const f of byExt('.js').filter((f) => !inWebApp(f) && rel(f).startsWith('site/'))) {
  const text = readFileSync(f, 'utf8');
  for (const m of text.matchAll(/["'`]([\w./-]+\.html)(?:[?#][^"'`]*)?["'`]/g)) {
    // JS paths resolve from the page, and all pages live in the web root (site/)
    if (!existsSync(join(WEB_ROOT, m[1].replace(/^\.?\//, '')))) {
      errors.push(`Broken page reference in ${rel(f)}:${lineOf(text, m.index)} -> "${m[1]}"`);
    }
  }
}
for (const f of byExt('.ts', '.tsx', '.jsx').filter((f) => rel(f).startsWith('site/'))) {
  errors.push(`${rel(f)}: TypeScript/JSX files are not allowed in the static site (site/).`);
}
if (existsSync(join(ROOT, 'package.json'))) {
  const pkg = readFileSync(join(ROOT, 'package.json'), 'utf8');
  if (/"(react|typescript|tailwindcss|vite)"/.test(pkg)) {
    errors.push('package.json pulls in React/TypeScript/Tailwind/Vite. Epiphany has no build step.');
  }
}

// 4. Secrets
for (const f of files) {
  const name = rel(f);
  if (/(^|\/)\.env(\.|$)/.test(name) && !name.endsWith('.env.example')) {
    errors.push(`${name}: .env files must never be committed.`);
  }
}
const SECRET_PATTERNS = [
  [/eyJhbGciOi[\w-]{10,}\.[\w-]{10,}\.[\w-]{10,}/, 'a JWT / Supabase key'],
  [/\b(sk|rk)_(live|test)_[0-9a-zA-Z]{16,}/, 'a Stripe-style secret key'],
  [/\bAKIA[0-9A-Z]{16}\b/, 'an AWS access key'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'a private key'],
  [/\bAIza[0-9A-Za-z_-]{35}\b/, 'a Google API key'],
  [/\bgh[pousr]_[0-9A-Za-z]{30,}\b/, 'a GitHub token'],
  [/\bsb_secret_[0-9A-Za-z_-]{16,}/, 'a Supabase secret key'],
  [/\bgsk_[0-9A-Za-z]{20,}/, 'a Groq API key'],
  [/\bxai-[0-9A-Za-z]{20,}/, 'an xAI API key'],
  [/\bsk-ant-[0-9A-Za-z_-]{20,}/, 'an Anthropic API key'],
];
for (const f of byExt('.html', '.js', '.mjs', '.css', '.md', '.json', '.txt', '.yml', '.yaml', '.ts', '.tsx', '.sql', '.toml')) {
  const text = readFileSync(f, 'utf8');
  for (const [re, label] of SECRET_PATTERNS) {
    const m = text.match(re);
    if (m) errors.push(`${rel(f)}:${lineOf(text, m.index)} looks like it contains ${label}. Remove it and rotate the key.`);
  }
}

// 5. Image weight (warning only)
for (const f of byExt('.jpg', '.jpeg', '.png', '.gif', '.webp')) {
  const kb = Math.round(statSync(f).size / 1024);
  if (kb > IMAGE_WARN_KB) warnings.push(`${rel(f)} is ${kb} KB (aim for under ${IMAGE_WARN_KB} KB on mobile data).`);
}

// Report
const summary = [];
summary.push(`Checked ${byExt('.html').length} HTML, ${byExt('.js', '.mjs').length} JS files, ${byExt('.jpg', '.jpeg', '.png', '.gif', '.webp').length} images.`);
if (warnings.length) summary.push(`\nWarnings (${warnings.length}):\n- ` + warnings.join('\n- '));
if (errors.length) summary.push(`\nErrors (${errors.length}):\n- ` + errors.join('\n- '));
else summary.push('\nNo errors.');
console.log(summary.join('\n'));
process.exit(errors.length ? 1 : 0);
