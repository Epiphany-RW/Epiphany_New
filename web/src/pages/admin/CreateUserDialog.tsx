import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { Eye, EyeOff, Loader2, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AccountExists, adminCreateUser, adminListUsers } from "@/lib/store";
import type { Role } from "@/lib/types";
import { cn } from "@/lib/utils";

/** Admins make accounts for people (the only way to get an admin account besides promotion). */
export function CreateUserDialog() {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [role, setRole] = useState<Role>("user");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The email is taken: whose account it is, once found. */
  const [taken, setTaken] = useState<{ id: string | null } | null>(null);
  // Admin accounts get full control, so creating one takes a second, explicit click.
  const [adminAsked, setAdminAsked] = useState(false);

  const reset = () => {
    setName("");
    setEmail("");
    setPassword("");
    setShow(false);
    setRole("user");
    setError(null);
    setTaken(null);
    setAdminAsked(false);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setTaken(null);
    if (role === "admin" && !adminAsked) {
      setAdminAsked(true);
      return;
    }
    setBusy(true);
    try {
      await adminCreateUser({ name, email, password, role });
      toast.success(`Account made for ${name.trim()}. Give them the email and password privately.`);
      setOpen(false);
      reset();
    } catch (err) {
      if (err instanceof AccountExists) {
        const wanted = email.trim().toLowerCase();
        const id = await adminListUsers().then((all) => all.find((u) => u.email.toLowerCase() === wanted)?.id ?? null, () => null);
        setTaken({ id });
      }
      setError(err instanceof Error ? err.message : "That didn't work. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) reset(); }}>
      <DialogTrigger asChild>
        <Button variant="gold"><UserPlus aria-hidden="true" />Create account</Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Create an account</DialogTitle>
          <DialogDescription>They can sign in straight away with this email and password. Share the password privately.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4" noValidate>
          <div className="space-y-1.5">
            <Label htmlFor="cu-name">Full name</Label>
            <Input id="cu-name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" required />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cu-email">Email</Label>
            <Input id="cu-email" type="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" required />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cu-pw">Password</Label>
            <div className="relative">
              <Input id="cu-pw" type={show ? "text" : "password"} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" placeholder="At least 8 characters" className="pr-11" required />
              <button type="button" onClick={() => setShow((s) => !s)} className="absolute right-0 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:text-foreground" aria-label={show ? "Hide password" : "Show password"}>
                {show ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
              </button>
            </div>
          </div>
          <fieldset className="space-y-1.5">
            <legend className="text-sm font-medium">Type of account</legend>
            <div className="grid grid-cols-2 gap-2">
              {([["user", "Regular", "Books and posts on the app"], ["admin", "Admin", "Full control of Epiphany"]] as const).map(([r, label, hint]) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => {
                    setRole(r);
                    setAdminAsked(false);
                  }}
                  aria-pressed={role === r}
                  className={cn("rounded-lg border p-3 text-left text-sm", role === r ? "border-gold bg-secondary" : "border-border hover:bg-secondary/60")}
                >
                  <span className="block font-medium">{label}</span>
                  <span className="block text-xs text-muted-foreground">{hint}</span>
                </button>
              ))}
            </div>
          </fieldset>
          {adminAsked && (
            <p className="rounded-lg border border-gold/50 bg-gold/10 px-3 py-2 text-sm" role="alert">
              <strong>Make {name.trim() || "this person"} an admin?</strong> Admins can see every account, suspend people, delete listings and make other admins. Click "Yes, create admin" to go ahead.
            </p>
          )}
          {error && <p className="rounded-lg bg-destructive/15 px-3 py-2 text-sm text-red-800 dark:text-red-200" role="alert">
            {error}{" "}
            {taken?.id ? (
              <Link to={`/admin/users/${encodeURIComponent(taken.id)}`} className="inline-flex min-h-11 items-center font-semibold underline underline-offset-2 md:min-h-0">Open their account</Link>
            ) : taken ? "We couldn't find it in the Users list, so its profile may be missing." : null}
          </p>}
          <DialogFooter>
            <Button type="submit" variant="gold" disabled={busy}>
              {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
              {role === "admin" ? (adminAsked ? "Yes, create admin" : "Create admin account") : "Create account"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
