import { useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { Eye, EyeOff, Info, Loader2, Lock, Mail, ShieldCheck, Store, User as UserIcon } from "lucide-react";
import { ForgotPasswordForm, ForgotPasswordLink } from "@/components/ForgotPassword";
import { Layout } from "@/components/Layout";
import { LogoMark } from "@/components/Logo";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useUser } from "@/hooks/use-store";
import { firstName } from "@/lib/format";
import {
  backendMode, googleSignInAvailable, NeedsEmailConfirmation, signIn, signInWithGoogle, signUp, testLoginsAvailable, testSignIn, type TestAccount,
} from "@/lib/store";
import { safeNext } from "@/lib/utils";
import { toast } from "sonner";

function PasswordField({ id, value, onChange, autoComplete, placeholder }: { id: string; value: string; onChange: (v: string) => void; autoComplete: string; placeholder: string }) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
      <Input id={id} type={show ? "text" : "password"} value={value} onChange={(e) => onChange(e.target.value)} autoComplete={autoComplete} placeholder={placeholder} className="pl-9 pr-12" required />
      <button
        type="button"
        onClick={() => setShow((s) => !s)}
        className="absolute right-0 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:text-foreground"
        aria-label={show ? "Hide password" : "Show password"}
      >
        {show ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
      </button>
    </div>
  );
}

export default function Login() {
  const user = useUser();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNext(params.get("next"));
  // "Sign in to continue" only when an action (book, save, post) sent them here.
  const fromAction = !!next && (/[?&](book|save)=1$/.test(next) || next.startsWith("/post") || next.startsWith("/account") || next.startsWith("/home"));
  // Full details, the map and trip plans need an account; browsing the cards doesn't.
  const fromListing = !!next && (/^\/(listing\/|map|trip)/.test(next) || params.get("trip") === "1");
  // The admin site only signs existing admins in: no sign-up, no Google.
  const [mode, setMode] = useState(!__ADMIN_SITE__ && params.get("mode") === "signup" ? "signup" : "signin");
  const HOME = __ADMIN_SITE__ ? "/admin" : "/home";
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [consent, setConsent] = useState(false);
  // "Forgot password?" swaps the sign-in form for the reset request (?forgot=1 opens it directly).
  const [forgot, setForgot] = useState(params.get("forgot") === "1");

  if (user && !busy) return <Navigate to={next ?? HOME} replace />;

  const done = (to: string, who: string) => {
    toast.success(`Welcome, ${firstName(who)}`);
    navigate(next ?? to, { replace: true });
  };

  const onSignIn = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy("signin");
    try {
      const u = await signIn(email, password);
      done(HOME, u.name);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign in didn't work. Try again.");
      setBusy(null);
    }
  };
  const onSignUp = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy("signup");
    try {
      const u = await signUp({ name, email, password, consent });
      done("/home", u.name);
    } catch (err) {
      if (err instanceof NeedsEmailConfirmation) {
        toast.success(err.message, { duration: 10000 });
        setBusy(null);
        setPassword("");
        setMode("signin");
        return;
      }
      setError(err instanceof Error ? err.message : "That didn't work. Try again.");
      setBusy(null);
    }
  };
  const onTest = async (kind: TestAccount) => {
    setBusy(kind);
    try {
      const u = await testSignIn(kind);
      done(__ADMIN_SITE__ ? "/admin" : kind === "operator" ? "/account" : "/home", u.name);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "That test login didn't work.");
      setBusy(null);
    }
  };
  const onGoogle = async () => {
    setError(null);
    setBusy("google");
    try {
      await signInWithGoogle(); // leaves the page, then comes back to /login
    } catch (err) {
      setError(err instanceof Error ? err.message : "Google sign-in didn't start. Try again.");
      setBusy(null);
    }
  };

  const switchMode = (m: string) => {
    setMode(m);
    setError(null);
  };

  return (
    // Sent here from another page (to book, save or post): offer the way back without signing in.
    <Layout title={mode === "signup" ? "Create an account" : "Sign in"} back={next ? { to: next.replace(/[?&](book|save)=1$/, ""), direct: true } : false} flushFooter>
      <div className="dark brand-band relative overflow-hidden bg-gradient-to-br from-primary via-primary to-primary/80">
        <div className="rw-pattern pointer-events-none absolute inset-0" aria-hidden="true" />
        <div className="container relative grid gap-10 py-8 md:py-16 lg:grid-cols-[1fr_440px] lg:items-center">
          <div className={__ADMIN_SITE__ ? "hidden" : "hidden text-white lg:block"}>
            <LogoMark className="h-24 w-24 text-white" />
            <p className="mt-6 max-w-md text-4xl font-bold leading-tight tracking-tight">One account for booking and posting</p>
            <ul className="mt-6 max-w-md space-y-3 text-white/90">
              <li className="flex gap-3"><ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-gold" aria-hidden="true" />Register for events, plan visits and order from local makers.</li>
              <li className="flex gap-3"><ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-gold" aria-hidden="true" />Keep your booking codes in one place.</li>
              <li className="flex gap-3"><ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-gold" aria-hidden="true" />Run something? Become an operator and post for free.</li>
            </ul>
          </div>

          <div className="mx-auto w-full max-w-md">
            <h1 className="sr-only">{mode === "signup" ? "Create an account" : "Sign in"}</h1>
            {next && (fromAction || fromListing) && (
              <p className="mb-4 flex gap-2 rounded-xl bg-background/40 p-3 text-sm text-white backdrop-blur" role="note">
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-gold" aria-hidden="true" />
                {fromListing && !fromAction
                  ? "Sign in or create a free account to get the full Epiphany experience. You'll go straight back to where you were."
                  : "Sign in to continue. You'll go straight back to where you were."}
              </p>
            )}
            <div className="rounded-2xl border border-border bg-card p-6 shadow-2xl md:p-8">
              {forgot ? (
                <ForgotPasswordForm initialEmail={email} onBack={() => { setForgot(false); setError(null); }} />
              ) : (
              <>
              <Tabs value={mode} onValueChange={switchMode}>
                <TabsList className={`${__ADMIN_SITE__ ? "hidden" : "grid"} h-auto w-full grid-cols-2 rounded-xl bg-secondary p-1`}>
                  <TabsTrigger value="signin" className="rounded-lg px-1.5 data-[state=active]:bg-background">Sign in</TabsTrigger>
                  <TabsTrigger value="signup" className="rounded-lg px-1.5 data-[state=active]:bg-background">Create account</TabsTrigger>
                </TabsList>

                <TabsContent value="signin" className="mt-6">
                  <h2 className="text-2xl font-bold">{__ADMIN_SITE__ ? "Epiphany admin" : "Welcome back"}</h2>
                  <p className="mt-1 text-sm text-muted-foreground">{__ADMIN_SITE__ ? "For the Epiphany team only." : "Sign in with your email and password."}</p>
                  <form onSubmit={onSignIn} className="mt-6 space-y-4" noValidate>
                    <div className="space-y-1.5">
                      <Label htmlFor="in-email">Email</Label>
                      <div className="relative">
                        <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                        <Input id="in-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" inputMode="email" placeholder="you@example.com" className="pl-9" required />
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="in-pw">Password</Label>
                      <PasswordField id="in-pw" value={password} onChange={setPassword} autoComplete="current-password" placeholder="Your password" />
                    </div>
                    <ForgotPasswordLink onClick={() => { setForgot(true); setError(null); }} />
                    {error && mode === "signin" && <p className="rounded-lg bg-destructive/15 px-3 py-2 text-sm text-red-800 dark:text-red-200" role="alert">{error}</p>}
                    <Button type="submit" variant="gold" size="lg" className="w-full" disabled={!!busy}>
                      {busy === "signin" && <Loader2 className="animate-spin" aria-hidden="true" />}
                      Sign in
                    </Button>
                  </form>
                </TabsContent>

                <TabsContent value="signup" className="mt-6">
                  <h2 className="text-2xl font-bold">Create your account</h2>
                  <p className="mt-1 text-sm text-muted-foreground">Free. You need it to register, book, order or post.</p>
                  <form onSubmit={onSignUp} className="mt-6 space-y-4" noValidate>
                    <div className="space-y-1.5">
                      <Label htmlFor="up-name">Full name</Label>
                      <div className="relative">
                        <UserIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                        <Input id="up-name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" placeholder="e.g. Aline Uwase" className="pl-9" required />
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="up-email">Email</Label>
                      <div className="relative">
                        <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                        <Input id="up-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" inputMode="email" placeholder="you@example.com" className="pl-9" required />
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="up-pw">Password</Label>
                      <PasswordField id="up-pw" value={password} onChange={setPassword} autoComplete="new-password" placeholder="At least 8 characters" />
                    </div>
                    <div className="flex items-start gap-3 rounded-lg bg-secondary/60 p-3">
                      <Checkbox id="up-consent" checked={consent} onCheckedChange={(v) => setConsent(v === true)} className="mt-0.5" aria-describedby="consent-help" />
                      <div>
                        <Label htmlFor="up-consent" className="leading-snug">
                          I agree to the{" "}
                          <Link to="/privacy" target="_blank" className="font-semibold text-gold underline">privacy policy</Link>
                        </Label>
                        <p id="consent-help" className="mt-1 text-xs text-muted-foreground">It explains what we keep and why. Opens in a new tab.</p>
                      </div>
                    </div>
                    {error && mode === "signup" && <p className="rounded-lg bg-destructive/15 px-3 py-2 text-sm text-red-800 dark:text-red-200" role="alert">{error}</p>}
                    <Button type="submit" variant="gold" size="lg" className="w-full" disabled={!!busy}>
                      {busy === "signup" && <Loader2 className="animate-spin" aria-hidden="true" />}
                      Create account
                    </Button>
                  </form>
                </TabsContent>
              </Tabs>
              {googleSignInAvailable && !__ADMIN_SITE__ && (
                <div className="mt-6 border-t border-border pt-6">
                  <Button type="button" variant="outline" size="lg" className="w-full" onClick={onGoogle} disabled={!!busy}>
                    {busy === "google" && <Loader2 className="animate-spin" aria-hidden="true" />}
                    Continue with Google
                  </Button>
                  <p className="mt-2 text-center text-xs text-muted-foreground">
                    By continuing with Google you agree to the{" "}
                    <Link to="/privacy" target="_blank" className="font-semibold text-gold underline">privacy policy</Link>.
                  </p>
                </div>
              )}
              </>
              )}
            </div>

            {testLoginsAvailable && <section aria-labelledby="test-logins" className="mt-4 rounded-2xl border border-dashed border-white/30 bg-background/40 p-4 backdrop-blur">
              <h2 id="test-logins" className="text-sm font-semibold text-white">Test accounts</h2>
              <p className="mt-0.5 text-xs text-white/80">For testing only. One tap signs you in as a @test.invalid account{backendMode === "local" ? " stored in this browser" : ""}.</p>
              <div className="mt-3 grid grid-cols-3 gap-2">
                {([
                  ["visitor", "Visitor", UserIcon],
                  ["operator", "Operator", Store],
                  ["admin", "Admin", ShieldCheck],
                ] as const).map(([k, label, Icon]) => (
                  <Button key={k} type="button" variant="outline" className="h-auto flex-col gap-1 border-white/25 bg-background/50 px-1 py-2.5 text-white hover:bg-background/80" onClick={() => onTest(k)} disabled={!!busy}>
                    {busy === k ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Icon aria-hidden="true" />}
                    <span className="text-xs">Test {label}</span>
                  </Button>
                ))}
              </div>
            </section>}
          </div>
        </div>
      </div>
    </Layout>
  );
}
