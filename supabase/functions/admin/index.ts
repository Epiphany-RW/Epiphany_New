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
//   setRole      { userId, role }   -> { ok: true }
//   setSuspended { userId, suspended } -> { ok: true }
//   deleteUser   { userId }         -> { ok: true }
//   createUser   { email, name, password, role } -> { ok: true, userId }
//                Admin-made accounts (admins can only be made this way or
//                promoted by another admin; nobody can sign up as admin).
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
  if (action !== "listUsers" && action !== "createUser" && !UUID.test(userId)) return fail("Missing or invalid userId.");

  const activeAdmins = async () => {
    const { count } = await db.from("profiles").select("id", { count: "exact", head: true }).eq("role", "admin").eq("suspended", false);
    return count ?? 0;
  };
  const target = async () => {
    const { data } = await db.from("profiles").select("id, role, suspended").eq("id", userId).maybeSingle();
    return data as { id: string; role: string; suspended: boolean } | null;
  };

  try {
    switch (action) {
      case "listUsers": {
        // Auth users (email, last sign-in), profiles, operators and counts.
        const authUsers: { id: string; email?: string; last_sign_in_at?: string | null; created_at: string }[] = [];
        for (let page = 1; page < 50; page++) {
          const { data, error } = await db.auth.admin.listUsers({ page, perPage: 1000 });
          if (error) throw error;
          authUsers.push(...data.users);
          if (data.users.length < 1000) break;
        }
        const [profiles, operators, listings, bookings] = await Promise.all([
          db.from("profiles").select("*"),
          db.from("operators").select("*"),
          db.from("listings").select("operator_id"),
          db.from("bookings").select("user_id"),
        ]);
        for (const r of [profiles, operators, listings, bookings]) if (r.error) throw r.error;
        const count = (rows: Record<string, string | null>[], key: string) => {
          const m = new Map<string, number>();
          for (const r of rows) if (r[key]) m.set(r[key]!, (m.get(r[key]!) ?? 0) + 1);
          return m;
        };
        const nListings = count(listings.data!, "operator_id");
        const nBookings = count(bookings.data!, "user_id");
        const ops = new Map(operators.data!.map((o) => [o.user_id, o]));
        const auth = new Map(authUsers.map((u) => [u.id, u]));
        const users = profiles.data!.map((p) => ({
          profile: p,
          operator: ops.get(p.id) ?? null,
          email: auth.get(p.id)?.email ?? p.email ?? "",
          lastSignInAt: auth.get(p.id)?.last_sign_in_at ?? null,
          listings: nListings.get(p.id) ?? 0,
          bookings: nBookings.get(p.id) ?? 0,
        }));
        return json({ users });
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
          const { error: rErr } = await db.from("profiles").update({ role: "admin" }).eq("id", id);
          if (rErr) throw rErr;
        }
        return json({ ok: true, userId: id });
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
