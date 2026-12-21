import { useEffect, useState, type FormEvent } from "react";
import { Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { Eye, EyeOff, Loader2, Lock, Mail } from "lucide-react";
import { ForgotPasswordForm, ForgotPasswordLink } from "@/components/ForgotPassword";
import { LogoMark } from "@/components/Logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { signingOut, useUser } from "@/hooks/use-store";
import { signIn, signOut } from "@/lib/store";
import { safeNext } from "@/lib/utils";

/** Admin site sign-in. Existing accounts only: admin accounts are made by other admins. */
export default function AdminLogin() {
  const user = useUser();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const raw = safeNext(params.get("next"));
  const next = raw && /^\/admin(?:[/?#]|$)/.test(raw) ? raw : "/admin";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const NOT_ADMIN = "This account isn't an Epiphany admin. Sign in with an admin account.";
  const [error, setError] = useState<string | null>(params.get("denied") ? NOT_ADMIN : null);
  const [forgot, setForgot] = useState(params.get("forgot") === "1");

  useEffect(() => {
    document.title = "Sign in | Epiphany admin";
  }, []);

  if (user && !busy) return <Navigate to={next} replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const u = await signIn(email, password);
      if (u.role !== "admin" || u.suspended) {
        signingOut.current = true;
        await signOut().catch(() => undefined);
        signingOut.current = false;
        setError(u.suspended && u.role === "admin" ? "This admin account is suspended. Ask another Epiphany admin." : NOT_ADMIN);
        setBusy(false);
        return;
      }
      navigate(next, { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign in didn't work. Try again.");
      setBusy(false);
    }
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex flex-col items-center text-center">
          <LogoMark className="h-14 w-14" />
          <h1 className="mt-3 text-2xl font-bold tracking-tight">Epiphany admin</h1>
          <p className="mt-1 text-sm text-muted-foreground">For the Epiphany team only.</p>
        </div>
        {forgot ? (
          <div className="rounded-2xl border border-border bg-card p-6 shadow-xl">
            <ForgotPasswordForm idPrefix="afp" initialEmail={email} onBack={() => { setForgot(false); setError(null); }} />
          </div>
        ) : (
        <form onSubmit={submit} className="space-y-4 rounded-2xl border border-border bg-card p-6 shadow-xl" noValidate>
          <div className="space-y-1.5">
            <Label htmlFor="a-email">Email</Label>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input id="a-email" type="email" inputMode="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className="pl-9" required />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="a-pw">Password</Label>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input id="a-pw" type={show ? "text" : "password"} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className="pl-9 pr-12" required />
              <button type="button" onClick={() => setShow((s) => !s)} className="absolute right-0 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:text-foreground" aria-label={show ? "Hide password" : "Show password"}>
                {show ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
              </button>
            </div>
          </div>
          <ForgotPasswordLink onClick={() => { setForgot(true); setError(null); }} />
          {error && <p className="rounded-lg bg-destructive/15 px-3 py-2 text-sm text-red-800 dark:text-red-200" role="alert">{error}</p>}
          <Button type="submit" variant="gold" size="lg" className="w-full" disabled={busy}>
            {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
            Sign in
          </Button>
          <p className="text-center text-xs text-muted-foreground">No account? Ask an Epiphany admin to create one for you.</p>
        </form>
        )}
      </div>
    </main>
  );
}
