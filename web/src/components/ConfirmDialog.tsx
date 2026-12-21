import { useCallback, useState, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export interface ConfirmOptions {
  title: string;
  /** What will happen, in plain words. */
  body: ReactNode;
  confirmLabel: string;
  /** The way out. Say what is kept when the action is itself a "Cancel". */
  cancelLabel?: string;
  /** Red confirm button for things that delete or remove. */
  destructive?: boolean;
  /** Runs on confirm. Throw to keep the dialog open and show the error. */
  onConfirm: () => Promise<void>;
  /** Toast shown when onConfirm succeeds. */
  success?: string;
}

/**
 * One confirm dialog per page: `const { confirm, dialog } = useConfirm()`,
 * render {dialog}, then call confirm({...}) from a button.
 */
export function useConfirm() {
  const [opts, setOpts] = useState<ConfirmOptions | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const confirm = useCallback((o: ConfirmOptions) => {
    setError(null);
    setOpts(o);
  }, []);

  const run = async () => {
    if (!opts) return;
    setBusy(true);
    setError(null);
    try {
      await opts.onConfirm();
      if (opts.success) toast.success(opts.success);
      setOpts(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't work. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const dialog = (
    <Dialog open={!!opts} onOpenChange={(o) => !o && !busy && setOpts(null)}>
      <DialogContent className="max-w-md border-border bg-card">
        {opts && (
          <>
            <DialogHeader className="text-left">
              <DialogTitle>{opts.title}</DialogTitle>
              <DialogDescription asChild>
                <div className="space-y-2 pt-1 text-sm leading-relaxed text-muted-foreground">{opts.body}</div>
              </DialogDescription>
            </DialogHeader>
            {error && <p className="rounded-lg bg-destructive/15 px-3 py-2 text-sm text-red-800 dark:text-red-200" role="alert">{error}</p>}
            <DialogFooter className="gap-2 sm:gap-0">
              <Button type="button" variant="outline" onClick={() => setOpts(null)} disabled={busy}>{opts.cancelLabel ?? "Cancel"}</Button>
              <Button type="button" variant={opts.destructive ? "destructive" : "gold"} onClick={run} disabled={busy}>
                {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
                {opts.confirmLabel}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );

  return { confirm, dialog };
}
