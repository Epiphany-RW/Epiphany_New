import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Eye, EyeOff, KeyRound, Loader2, Lock } from "lucide-react";
import { toast } from "sonner";
import { Layout } from "@/components/Layout";
import { LogoMark } from "@/components/Logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { firstName } from "@/lib/format";
import { passwordRecovery, setNewPassword } from "@/lib/store";
import { RESET_LINK_INVALID } from "@/lib/store-core";

/**
 * "Set a new password", opened from the reset email (both sites). Supabase
 * signs the person in with a recovery session when the link opens; this page
 * sets the new password on it and carries on to the app. The local store
 * uses ?token= from the sign-in page instead of an email.
 */
export default function ResetPassword() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const token = params.get("token");
  const [state] = useState(() => passwordRecovery(token).state);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ field: "password" | "confirm" | "form"; text: string } | null>(null);
  const [linkBroken, setLinkBroken] = useState(state === "invalid");
  const home = __ADMIN_SITE__ ? "/admin" : "/home";

  useEffect(() => {
    document.title = __ADMIN_SITE__ ? "Set a new password | Epiphany admin" : "Set a new password | Epiphany";
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password.length < 8) return setError({ field: "password", text: "Use at least 8 characters." });
    if (confirm !== password) return setError({ field: "confirm", text: "The two passwords don't match. Type the same password in both boxes." });
    setBusy(true);
    try {
      const u = await setNewPassword(password, token);
      toast.success(`Password changed. Welcome back, ${firstName(u.name)}`);
      navigate(home, { replace: true });
    } catch (err) {
      const text = err instanceof Error ? err.message : "Your new password didn't save. Try again.";
      if (text === RESET_LINK_INVALID) setLinkBroken(true);
      else setError({ field: "form", text });
      setBusy(false);
    }
  };

  const askAgain = (
    <Button asChild variant="gold" size="lg" className="mt-6 w-full">
      <Link to="/login?forgot=1">Ask for a new link</Link>
    </Button>
  );

  let body: ReactNode;
  if (linkBroken) {
    body = (
      <div role="alert">
        <h2 className="text-2xl font-bold">This link can't be used</h2>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">It has expired or was already used: each reset link works once, for a limited time. Ask for a new one.</p>
        {askAgain}
      </div>
    );
  } else if (state === "none") {
    body = (
      <div>
        <h2 className="text-2xl font-bold">Open the link from your email</h2>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          To set a new password, use the link in the reset email we sent you. No email? Ask for one from the sign-in page.
        </p>
        {askAgain}
      </div>
    );
  } else {
    const fieldError = (f: "password" | "confirm") => (error?.field === f ? `rp-${f}-error` : undefined);
    body = (
      <div>
        <KeyRound className="h-8 w-8 text-gold" aria-hidden="true" />
        <h2 className="mt-3 text-2xl font-bold">Set a new password</h2>
        <p className="mt-1 text-sm text-muted-foreground">At least 8 characters. You'll be signed in straight after.</p>
        <form onSubmit={submit} className="mt-6 space-y-4" noValidate>
          <div className="space-y-1.5">
            <Label htmlFor="rp-password">New password</Label>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input
                id="rp-password"
                type={show ? "text" : "password"}
                autoComplete="new-password"
                value={password}
                onChange={(e) => { setPassword(e.target.value); setError(null); }}
                className="pl-9 pr-12"
                aria-invalid={error?.field === "password"}
                aria-describedby={fieldError("password") ?? "rp-hint"}
                required
                autoFocus
              />
              <button
                type="button"
                onClick={() => setShow((s) => !s)}
                className="absolute right-0 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:text-foreground"
                aria-label={show ? "Hide passwords" : "Show passwords"}
                aria-pressed={show}
              >
                {show ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
              </button>
            </div>
            <p id="rp-hint" className="text-xs text-muted-foreground">At least 8 characters.</p>
            {error?.field === "password" && <p id="rp-password-error" className="text-sm text-red-700 dark:text-red-300" role="alert">{error.text}</p>}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="rp-confirm">Type it again</Label>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input
                id="rp-confirm"
                type={show ? "text" : "password"}
                autoComplete="new-password"
                value={confirm}
                onChange={(e) => { setConfirm(e.target.value); setError(null); }}
                className="pl-9"
                aria-invalid={error?.field === "confirm"}
                aria-describedby={fieldError("confirm")}
                required
              />
            </div>
            {error?.field === "confirm" && <p id="rp-confirm-error" className="text-sm text-red-700 dark:text-red-300" role="alert">{error.text}</p>}
          </div>
          {error?.field === "form" && <p className="rounded-lg bg-destructive/15 px-3 py-2 text-sm text-red-800 dark:text-red-200" role="alert">{error.text}</p>}
          <Button type="submit" variant="gold" size="lg" className="w-full" disabled={busy}>
            {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
            Save new password
          </Button>
        </form>
      </div>
    );
  }

  const card = <div className="rounded-2xl border border-border bg-card p-6 shadow-2xl md:p-8">{body}</div>;

  if (__ADMIN_SITE__) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-background px-4 py-10">
        <div className="w-full max-w-sm">
          <div className="mb-6 flex flex-col items-center text-center">
            <LogoMark className="h-14 w-14" />
            <h1 className="mt-3 text-2xl font-bold tracking-tight">Epiphany admin</h1>
          </div>
          {card}
        </div>
      </main>
    );
  }
  return (
    <Layout title="Set a new password" flushFooter>
      <div className="dark brand-band relative overflow-hidden bg-gradient-to-br from-primary via-primary to-primary/80">
        <div className="rw-pattern pointer-events-none absolute inset-0" aria-hidden="true" />
        <div className="container relative py-8 md:py-16">
          <div className="mx-auto w-full max-w-md">
            <h1 className="sr-only">Set a new password</h1>
            {card}
          </div>
        </div>
      </div>
    </Layout>
  );
}
