import { useState, type FormEvent } from "react";
import { Loader2, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

/** Reasons the operator sees as the fixes to make. */
const REASONS = [
  "The photo isn't of this listing, or isn't clear.",
  "The description is too short or doesn't say what it is.",
  "The date, time or place is wrong or missing.",
  "The price is wrong or missing.",
  "It looks like a duplicate of another listing.",
  "It isn't allowed on Epiphany (spam, scam or not in Rwanda).",
];

/** Reject with a reason (required): picked from the list, typed, or both. Passed to the operator as fixes. */
export function RejectDialog({ open, onOpenChange, title, onReject }: { open: boolean; onOpenChange: (o: boolean) => void; title: string; onReject: (fixes: string[]) => Promise<void> }) {
  const [picked, setPicked] = useState<string[]>([]);
  const [other, setOther] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fixes = [...picked, ...(other.trim() ? [other.trim()] : [])];

  const reset = () => {
    setPicked([]);
    setOther("");
    setError(null);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!fixes.length) {
      setError("Pick a reason or write one, so the operator knows what to fix.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onReject(fixes);
      onOpenChange(false);
      reset();
    } catch (err) {
      setError(err instanceof Error ? err.message : "That didn't work. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { onOpenChange(o); if (!o) reset(); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Reject "{title || "Untitled"}"?</DialogTitle>
          <DialogDescription>The operator sees these reasons as the fixes to make. Pick at least one, or write your own.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4" noValidate>
          <fieldset className="space-y-2">
            <legend className="sr-only">Reasons</legend>
            {REASONS.map((r) => {
              const on = picked.includes(r);
              return (
                <button
                  key={r}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setPicked((p) => (on ? p.filter((x) => x !== r) : [...p, r]))}
                  className={cn("flex min-h-11 w-full items-center rounded-lg border px-3 py-2 text-left text-sm", on ? "border-gold bg-secondary" : "border-border hover:bg-secondary/60")}
                >
                  {r}
                </button>
              );
            })}
          </fieldset>
          <div className="space-y-1.5">
            <Label htmlFor="reject-other">Another reason or more detail</Label>
            <Textarea id="reject-other" value={other} onChange={(e) => setOther(e.target.value)} maxLength={300} rows={3} placeholder="For example: the entry price changed to RWF 5,000 this year." />
          </div>
          {error && <p className="rounded-lg bg-destructive/15 px-3 py-2 text-sm text-red-800 dark:text-red-200" role="alert">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>Keep it waiting</Button>
            <Button type="submit" variant="destructive" disabled={busy}>
              {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : <XCircle aria-hidden="true" />}
              Reject
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
