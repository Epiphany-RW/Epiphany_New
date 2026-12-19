// Epiphany admin Edge Function.
//
// Deploy: supabase functions deploy admin   (see supabase/README.md)
//
// Everything here needs more than row-level security allows, so it runs on
// the server with the service role key, which Supabase provides to the
// function as SUPABASE_SERVICE_ROLE_KEY. That key never reaches the browser.
//
// Every request:
//   1. must carry the caller's Supabase session (Authorization: Bearer <jwt>);
//   2. the JWT is verified with Supabase Auth;
//   3. the caller's profiles.role must be 'admin' and the account not suspended.
// Only then is the action run.
//
// Actions (POST JSON { action, ... }):
//   listUsers                       -> { users: AdminUser[] }
//                Every account that can sign in, also one without a profiles
//                row (profileMissing: true), so none is ever invisible.
//   repairProfile { userId }        -> { ok: true, created }
//                Creates the profile of an account that has none, as the
//                sign-up trigger would: always role 'user'. An existing
//                profile is never touched.
//   setRole      { userId, role }   -> { ok: true }
//   setSuspended { userId, suspended } -> { ok: true }
//   deleteUser   { userId }         -> { ok: true }
//   createUser   { email, name, password, role } -> { ok: true, userId }
//                Admin-made accounts (admins can only be made this way or
//                promoted by another admin; nobody can sign up as admin).
//   importCandidatePhoto { listingId } -> { url }
//                Copies the listing's image_candidate photo (a source's photo,
//                kept as a link) into the listing-photos bucket and returns its
//                public URL. For when the admin's browser can't fetch it (CORS).
//                https only, never private or internal addresses, 10 s timeout,
//                JPEG/PNG/WebP up to 8 MB (the bucket itself takes up to 3 MB).
//                The app then saves it as the listing's photo.
//
// The database also refuses to demote, suspend or delete the last admin
// (0005_admin.sql), so this check can't be skipped by calling the API directly.

import { createClient } from "npm:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const fail = (message: string, status = 400) => json({ error: message }, status);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/* ── Whole tables ─────────────────────────────────────────────────────────── */
/** The database API sends at most 1000 rows per request and doesn't say it stopped there. */
const PAGE = 1000;
interface PageResult { data: unknown[] | null; error: { code?: string; message: string } | null; count: number | null }

/** Every row, a page at a time. `page` asks for count: "exact" and orders by the unique `key`. */
async function allRows<T extends Record<string, unknown>>(key: string, page: (from: number, to: number) => PromiseLike<PageResult>): Promise<T[]> {
  const rows = new Map<unknown, T>();
  for (let from = 0; ; ) {
    const { data, error, count } = await page(from, from + PAGE - 1);
    // PGRST103: rows were deleted meanwhile, so this page is past the end.
    if (error && !(error.code === "PGRST103" && from > 0)) throw error;
    const got = (error ? [] : data ?? []) as T[];
    for (const r of got) rows.set(r[key], r);
    from += got.length;
    if (!got.length || (count === null ? got.length < PAGE : from >= count)) return [...rows.values()];
  }
}

interface AuthUser { id: string; email?: string; last_sign_in_at?: string | null; created_at: string; user_metadata?: Record<string, unknown> }

/** The profile the sign-up trigger (handle_new_user, 0001) makes for this account. */
function newProfile(u: AuthUser) {
  const meta = u.user_metadata ?? {};
  const text = (v: unknown) => (typeof v === "string" ? v : "");
  const consent = String(meta.consent) === "true";
  return {
    id: u.id,
    name: (text(meta.name) || text(meta.full_name) || (u.email ?? "").split("@")[0]).trim().slice(0, 80),
    email: u.email ?? null,
    role: "user",
    consent_at: consent ? u.created_at : null,
    consent_version: consent ? text(meta.consent_version).slice(0, 40) || null : null,
    created_at: u.created_at,
  };
}

/* ── importCandidatePhoto ─────────────────────────────────────────────────── */
const PHOTO_BUCKET = "listing-photos";
const MAX_DOWNLOAD = 8 * 1024 * 1024;
// listing-photos file_size_limit (0001_init.sql). Bigger files are refused by Storage.
const MAX_STORED = 3 * 1024 * 1024;
const PHOTO_EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const BY_HAND = "Save it from the source and use Add a photo.";

/** Loopback, private, link-local (cloud metadata), CGNAT, multicast and reserved ranges. */
function privateIp(raw: string): boolean {
  const ip = raw.toLowerCase().replace(/^\[|\]$/g, "");
  const v4 = ip.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) {
    const [a, b, c] = [Number(v4[1]), Number(v4[2]), Number(v4[3])];
    return a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127) || (a === 192 && b === 0 && c === 0) || (a === 198 && (b === 18 || b === 19));
  }
  if (!ip.includes(":")) return false;
  if (ip === "::" || ip === "::1") return true;
  const mapped = ip.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (mapped) return privateIp(mapped[1]);
  // Other IPv4-mapped/translated forms, unique-local fc00::/7, link-local fe80::/10, multicast, documentation.
  return /^(::ffff:|64:ff9b:|fc|fd|fe[89ab]|ff|2001:db8:)/.test(ip);
}

const isIpLiteral = (host: string) => /^\[.*\]$/.test(host) || /^\d{1,3}(\.\d{1,3}){3}$/.test(host);

/** null when the URL is fine to fetch, otherwise why not. */
async function unsafeUrl(u: URL): Promise<string | null> {
  if (u.protocol !== "https:") return "The photo link must start with https://.";
  if (u.username || u.password || (u.port && u.port !== "443")) return "That photo link isn't a normal web address.";
  const host = u.hostname.toLowerCase().replace(/\.$/, "");
  if (!host.includes(".") || /(^|\.)(localhost|local|internal|localdomain|home|lan|intranet)$/.test(host) || host === "metadata.google.internal") {
    return "That photo link points to a private address.";
  }
  if (isIpLiteral(host)) return privateIp(host) ? "That photo link points to a private address." : null;
  const resolve = (Deno as unknown as { resolveDns?: (h: string, t: "A" | "AAAA") => Promise<string[]> }).resolveDns;
  if (typeof resolve !== "function") {
    console.warn("importCandidatePhoto: Deno.resolveDns unavailable; hostname checks only");
    return null;
  }
  const ips: string[] = [];
  let lookedUp = false;
  for (const type of ["A", "AAAA"] as const) {
    try {
      ips.push(...(await resolve(host, type)));
      lookedUp = true;
    } catch (e) {
      if ((e as Error)?.name === "NotFound") lookedUp = true; // no records of this type
    }
  }
  if (!lookedUp) return "Couldn't look up the photo's web address.";
  if (!ips.length) return "The photo's web address doesn't exist.";
  return ips.some(privateIp) ? "That photo link points to a private address." : null;
}

/** What the first bytes say the file is (only the three types we store). */
function sniff(b: Uint8Array): string | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  const ascii = (from: number, to: number) => String.fromCharCode(...b.subarray(from, to));
  if (b.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  return null;
}

class ImportError extends Error {
  constructor(message: string, readonly status = 422) {
    super(message);
  }
}

/** Fetch a public https photo: every redirect hop is checked again; 10 s for the lot; 8 MB at most. */
async function fetchPhoto(raw: string): Promise<{ bytes: Uint8Array; type: string }> {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new ImportError("The saved photo link isn't a valid address.");
  }
  const signal = AbortSignal.timeout(10_000);
  let res: Response | null = null;
  for (let hop = 0; hop < 4; hop++) {
    const why = await unsafeUrl(u);
    if (why) throw new ImportError(why);
    res = await fetch(u, {
      redirect: "manual",
      signal,
      headers: { "User-Agent": "Mozilla/5.0 (compatible; PhotoImport/1.0)", Accept: "image/jpeg,image/png,image/webp" },
    });
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      await res.body?.cancel();
      u = new URL(res.headers.get("location")!, u);
      res = null;
      continue;
    }
    break;
  }
  if (!res) throw new ImportError("The source kept redirecting.", 502);
  if (!res.ok) {
    await res.body?.cancel();
    throw new ImportError(`The source didn't send the photo (error ${res.status}).`, 502);
  }
  const declared = (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (!PHOTO_EXT[declared]) {
    await res.body?.cancel();
    throw new ImportError("The source didn't send a JPG, PNG or WebP photo.");
  }
  const length = Number(res.headers.get("content-length") ?? 0);
  if (length > MAX_DOWNLOAD) {
    await res.body?.cancel();
    throw new ImportError("That photo is over 8 MB.", 413);
  }
  const reader = res.body?.getReader();
  if (!reader) throw new ImportError("The source sent an empty file.", 502);
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_DOWNLOAD) {
      await reader.cancel();
      throw new ImportError("That photo is over 8 MB.", 413);
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    bytes.set(c, at);
    at += c.byteLength;
  }
  const type = sniff(bytes);
  if (!type) throw new ImportError("The source didn't send a JPG, PNG or WebP photo.");
  return { bytes, type };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return fail("Use POST.", 405);

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return fail("The admin function isn't configured.", 500);
  const db = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  // 1-2. Who is calling? Verify the JWT with Supabase Auth.
  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!jwt) return fail("Sign in again to continue.", 401);
  const { data: authData, error: authErr } = await db.auth.getUser(jwt);
  const caller = authData?.user;
  if (authErr || !caller) return fail("Sign in again to continue.", 401);

  // 3. Admins only (checked against the database, not the token's claims).
  const { data: me, error: meErr } = await db.from("profiles").select("role, suspended").eq("id", caller.id).maybeSingle();
  if (meErr) return fail("Couldn't check your account. Try again.", 500);
  if (!me || me.role !== "admin" || me.suspended) return fail("Only Epiphany admins can do that.", 403);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return fail("Send a JSON body.");
  }
  const action = String(body.action ?? "");
  const userId = typeof body.userId === "string" ? body.userId : "";
  if (action !== "listUsers" && action !== "createUser" && action !== "importCandidatePhoto" && !UUID.test(userId)) return fail("Missing or invalid userId.");

  const activeAdmins = async () => {
    const { count, error } = await db.from("profiles").select("id", { count: "exact", head: true }).eq("role", "admin").eq("suspended", false);
    if (error) throw error;
    return count ?? 0;
  };
  const target = async () => {
    const { data, error } = await db.from("profiles").select("id, role, suspended").eq("id", userId).maybeSingle();
    if (error) throw error;
    return data as { id: string; role: string; suspended: boolean } | null;
  };

  try {
    switch (action) {
      case "listUsers": {
        // Auth users (email, last sign-in), profiles, operators and counts.
        const auth = new Map<string, AuthUser>();
        for (let page = 1, seen = 0; ; page++) {
          const { data, error } = await db.auth.admin.listUsers({ page, perPage: PAGE });
          if (error) throw error;
          for (const u of data.users) auth.set(u.id, u);
          seen += data.users.length;
          const total = (data as { total?: number }).total ?? 0;
          if (!data.users.length || (total ? seen >= total : data.users.length < PAGE)) break;
        }
        const [profiles, operators, listings, bookings] = await Promise.all([
          allRows<Record<string, unknown> & { id: string; email: string | null }>("id", (from, to) => db.from("profiles").select("*", { count: "exact" }).order("id").range(from, to)),
          allRows<Record<string, unknown> & { user_id: string }>("user_id", (from, to) => db.from("operators").select("*", { count: "exact" }).order("user_id").range(from, to)),
          allRows<{ id: string; operator_id: string | null }>("id", (from, to) => db.from("listings").select("id, operator_id", { count: "exact" }).order("id").range(from, to)),
          allRows<{ id: string; user_id: string; cancelled_at: string | null }>("id", (from, to) => db.from("bookings").select("id, user_id, cancelled_at", { count: "exact" }).order("id").range(from, to)),
        ]);
        const tally = (ids: (string | null)[]) => {
          const m = new Map<string, number>();
          for (const id of ids) if (id) m.set(id, (m.get(id) ?? 0) + 1);
          return (id: string) => m.get(id) ?? 0;
        };
        const nListings = tally(listings.map((l) => l.operator_id));
        const nBookings = tally(bookings.map((b) => b.user_id));
        const nCancelled = tally(bookings.filter((b) => b.cancelled_at).map((b) => b.user_id));
        const ops = new Map(operators.map((o) => [o.user_id, o]));
        const known = new Set(profiles.map((p) => p.id));
        // Signed up while the lists were being read: the profile exists, we just read that table first. Look again.
        const unseen = [...auth.keys()].filter((id) => !known.has(id));
        for (let i = 0; i < unseen.length; i += 100) {
          const { data, error } = await db.from("profiles").select("*").in("id", unseen.slice(i, i + 100));
          if (error) throw error;
          for (const p of data) {
            profiles.push(p);
            known.add(p.id);
          }
        }
        const missing = [...auth.values()].filter((u) => !known.has(u.id));
        const row = (p: { id: string; email: string | null }, profileMissing: boolean) => ({
          profile: p,
          profileMissing,
          operator: ops.get(p.id) ?? null,
          email: auth.get(p.id)?.email ?? p.email ?? "",
          lastSignInAt: auth.get(p.id)?.last_sign_in_at ?? null,
          listings: nListings(p.id),
          bookings: nBookings(p.id), // cancelled ones included
          cancelledBookings: nCancelled(p.id),
        });
        const users = [...profiles.map((p) => row(p, false)), ...missing.map((u) => row(newProfile(u), true))];
        return json({ users });
      }

      case "repairProfile": {
        const { data, error } = await db.auth.admin.getUserById(userId);
        if (error && error.status !== 404) throw error;
        if (!data?.user) return fail("That account doesn't exist.", 404);
        // "on conflict do nothing": a profile that's already there keeps its role, suspension and name.
        const { data: made, error: pErr } = await db.from("profiles").upsert(newProfile(data.user), { onConflict: "id", ignoreDuplicates: true }).select("id");
        if (pErr) throw pErr;
        return json({ ok: true, created: !!made?.length });
      }

      case "setRole": {
        const role = body.role === "admin" ? "admin" : body.role === "user" ? "user" : null;
        if (!role) return fail("Role must be user or admin.");
        if (userId === caller.id) return fail("You can't change your own role. Ask another admin.", 409);
        const t = await target();
        if (!t) return fail("That account doesn't exist.", 404);
        if (t.role === "admin" && role === "user" && !t.suspended && (await activeAdmins()) <= 1) {
          return fail("This is the last active admin. Make someone else an admin first.", 409);
        }
        const { error } = await db.from("profiles").update({ role }).eq("id", userId);
        if (error) throw error;
        return json({ ok: true });
      }

      case "setSuspended": {
        const suspended = body.suspended === true;
        if (userId === caller.id) return fail("You can't suspend or unsuspend yourself. Ask another admin.", 409);
        const t = await target();
        if (!t) return fail("That account doesn't exist.", 404);
        if (suspended && t.role === "admin" && !t.suspended && (await activeAdmins()) <= 1) {
          return fail("This is the last active admin. Make someone else an admin first.", 409);
        }
        const { error } = await db.from("profiles").update({ suspended, suspended_at: suspended ? new Date().toISOString() : null }).eq("id", userId);
        if (error) throw error;
        return json({ ok: true });
      }

      case "deleteUser": {
        if (userId === caller.id) return fail("You can't delete your own account from here.", 409);
        const t = await target();
        if (t && t.role === "admin" && !t.suspended && (await activeAdmins()) <= 1) {
          return fail("This is the last active admin. Make someone else an admin first.", 409);
        }
        // Their listings are taken down and kept without an owner, so links and
        // other people's bookings still resolve. Deleting the auth user cascades
        // to the profile, operator details, bookings and saved list.
        const { error: lErr } = await db.from("listings").update({ status: "removed" }).eq("operator_id", userId).neq("status", "removed");
        if (lErr) throw lErr;
        const { error } = await db.auth.admin.deleteUser(userId);
        if (error) throw error;
        return json({ ok: true });
      }

      case "createUser": {
        const email = String(body.email ?? "").trim().toLowerCase();
        const name = String(body.name ?? "").trim().slice(0, 80);
        const password = String(body.password ?? "");
        const role = body.role === "admin" ? "admin" : "user";
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail("Enter a valid email.");
        if (name.length < 2) return fail("Enter their name.");
        if (password.length < 8) return fail("The password needs at least 8 characters.");
        const { data, error } = await db.auth.admin.createUser({
          email,
          password,
          email_confirm: true, // an admin vouches for it; they can sign in straight away
          user_metadata: { name },
        });
        if (error) {
          if (/already|registered|exists/i.test(error.message)) return fail("An account with that email already exists.", 409);
          throw error;
        }
        const id = data.user.id;
        if (role === "admin") {
          const { data: made, error: rErr } = await db.from("profiles").update({ role: "admin" }).eq("id", id).select("id");
          if (rErr) throw rErr;
          // An update that matches no row isn't an error, but nobody became an admin either.
          if (!made?.length) return fail("The account was made, but as a regular one: its profile is missing. Open it in Users to repair it, then make it an admin.", 500);
        }
        return json({ ok: true, userId: id });
      }

      case "importCandidatePhoto": {
        const listingId = typeof body.listingId === "string" ? body.listingId : "";
        if (!listingId || listingId.length > 200) return fail("Missing or invalid listingId.");
        const { data: row, error: lErr } = await db.from("listings").select("image_candidate").eq("id", listingId).maybeSingle();
        if (lErr) throw lErr;
        if (!row) return fail("That listing no longer exists.", 404);
        const candidate = (row as { image_candidate: { url?: unknown } | null }).image_candidate;
        if (!candidate || typeof candidate.url !== "string") return fail("That listing has no source photo any more.", 409);
        let photo: { bytes: Uint8Array; type: string };
        try {
          photo = await fetchPhoto(candidate.url);
        } catch (e) {
          if (e instanceof ImportError) return fail(`${e.message} ${BY_HAND}`, e.status);
          // Timeout, DNS or TLS failure, connection refused.
          console.error(action, e instanceof Error ? e.message : String(e));
          return fail(`Couldn't fetch the photo from the source. ${BY_HAND}`, 502);
        }
        if (photo.bytes.byteLength > MAX_STORED) return fail(`That photo is over 3 MB, too big to copy. ${BY_HAND}`, 413);
        const path = `admin/${caller.id}/${listingId.replace(/[^\w-]/g, "_").slice(0, 80)}-${Date.now()}.${PHOTO_EXT[photo.type]}`;
        const { error: upErr } = await db.storage.from(PHOTO_BUCKET).upload(path, photo.bytes, {
          contentType: photo.type,
          cacheControl: "31536000",
          upsert: false,
        });
        if (upErr) throw upErr;
        return json({ url: db.storage.from(PHOTO_BUCKET).getPublicUrl(path).data.publicUrl });
      }

      default:
        return fail(`Unknown action "${action}".`);
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e);
    // Messages raised by our own database triggers are written for people.
    if (/last active admin/i.test(msg)) return fail("This is the last active admin. Make someone else an admin first.", 409);
    console.error(action, msg);
    return fail("That didn't work on the server. Try again.", 500);
  }
});
