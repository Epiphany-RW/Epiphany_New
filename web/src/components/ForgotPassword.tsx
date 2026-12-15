import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, Loader2, Mail, MailCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { backendMode, requestPasswordReset } from "@/lib/store";

/**
 * "Forgot password?" on the public and admin sign-in pages. Asks for the
 * email and sends the reset link. The answer is the same whether or not the
 * email has an account, so the form can't be used to find out who's signed up.
 */
export function ForgotPasswordForm({ initialEmail = "", onBack, idPrefix = "fp" }: { initialEmail?: string; onBack: () => void; idPrefix?: string }) {
  const [email, setEmail] = useState(initialEmail);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<{ email: string; localToken: string | null } | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const r = await requestPasswordReset(email);
      setSent({ email: email.trim(), localToken: r.localToken });
    } catch (err) {
      setError(err instanceof Error ? err.message : "That didn't work. Try again.");
    } finally {
      setBusy(false);
    }
  };

  if (sent) {
    return (
      <div role="status">
        <MailCheck className="h-8 w-8 text-gold" aria-hidden="true" />
        <h2 className="mt-3 text-2xl font-bold">Check your email</h2>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          If there's an account for <span className="font-medium text-foreground">{sent.email}</span>, we've sent it a link to set a new password. It can take a few minutes; check your spam folder too.
        </p>
        {backendMode === "local" && sent.localToken && (
          <div className="mt-4 rounded-lg bg-secondary/60 p-3 text-sm">
            <p className="text-muted-foreground">This copy of the app keeps accounts in this browser, so no email is sent. Use this link instead.</p>
            <Button asChild variant="outline" className="mt-2 w-full">
              <Link to={`/reset-password?token=${encodeURIComponent(sent.localToken)}`}>Set a new password</Link>
            </Button>
          </div>
        )}
        <Button type="button" variant="ghost" className="mt-4 px-2" onClick={onBack}>
          <ArrowLeft aria-hidden="true" />
          Back to sign in
        </Button>
      </div>
    );
  }

  return (
    <div>
      <h2 className="text-2xl font-bold">Reset your password</h2>
      <p className="mt-1 text-sm text-muted-foreground">Enter the email you sign in with. We'll send you a link to set a new password.</p>
      <form onSubmit={submit} className="mt-6 space-y-4" noValidate>
        <div className="space-y-1.5">
          <Label htmlFor={`${idPrefix}-email`}>Email</Label>
          <div className="relative">
            <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input
              id={`${idPrefix}-email`}
              type="email"
              inputMode="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="pl-9"
              aria-invalid={!!error}
              aria-describedby={error ? `${idPrefix}-error` : undefined}
              required
              autoFocus
            />
          </div>
        </div>
        {error && <p id={`${idPrefix}-error`} className="rounded-lg bg-destructive/15 px-3 py-2 text-sm text-red-800 dark:text-red-200" role="alert">{error}</p>}
        <Button type="submit" variant="gold" size="lg" className="w-full" disabled={busy}>
          {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
          Send reset link
        </Button>
        <Button type="button" variant="ghost" className="w-full" onClick={onBack} disabled={busy}>
          <ArrowLeft aria-hidden="true" />
          Back to sign in
        </Button>
      </form>
    </div>
  );
}

/** The "Forgot password?" text link under a password field. */
export function ForgotPasswordLink({ onClick }: { onClick: () => void }) {
  return (
    <div className="-mt-2 flex justify-end">
      <button type="button" onClick={onClick} className="inline-flex min-h-11 items-center text-sm font-medium text-gold hover:underline">
        Forgot password?
      </button>
    </div>
  );
}
