import { useId, useState, type FormEvent } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TYPES, TYPE_ORDER } from "@/lib/constants";
import { fmtPhone, normalisePhone } from "@/lib/format";
import { adminSaveOperator } from "@/lib/store";
import type { ListingType, OperatorProfile } from "@/lib/types";
import { cn } from "@/lib/utils";

/** Admin edit of an operator's public details (or making someone an operator). */
export function OperatorForm({ userId, operator, onDone }: { userId: string; operator: OperatorProfile | null; onDone?: () => void }) {
  const id = useId();
  const [business, setBusiness] = useState(operator?.business ?? "");
  const [kinds, setKinds] = useState<ListingType[]>(operator?.kinds ?? ["event", "place", "item"]);
  const [phone, setPhone] = useState(operator ? fmtPhone(operator.phone) : "");
  const [wa, setWa] = useState(operator?.whatsapp ? fmtPhone(operator.whatsapp) : "");
  const [merchant, setMerchant] = useState(operator?.merchantCode ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const p = normalisePhone(phone);
    const w = wa.trim() ? normalisePhone(wa) : null;
    if (business.trim().length < 2) return setError("Enter the business name.");
    if (!kinds.length) return setError("Choose at least one thing they post.");
    if (!p) return setError("Enter a Rwandan phone number, like 078 123 4567.");
    if (wa.trim() && !w) return setError("The WhatsApp number isn't valid. Leave it empty for none.");
    if (merchant.trim() && !/^\d{4,8}$/.test(merchant.trim())) return setError("A MoMo merchant code is 4 to 8 digits.");
    setBusy(true);
    try {
      await adminSaveOperator(userId, { business: business.trim(), kinds, phone: p, whatsapp: w, merchantCode: merchant.trim() || null });
      toast.success(operator ? "Operator details saved" : "They're an operator now");
      onDone?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "That didn't save.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <div>
        <Label htmlFor={`${id}-b`}>Business name</Label>
        <Input id={`${id}-b`} className="mt-1.5" value={business} onChange={(e) => setBusiness(e.target.value)} maxLength={80} />
      </div>
      <fieldset>
        <legend className="text-sm font-medium">They post</legend>
        <div className="mt-1.5 flex flex-wrap gap-2">
          {TYPE_ORDER.map((k) => {
            const on = kinds.includes(k);
            return (
              <label key={k} className={cn("flex min-h-10 cursor-pointer items-center rounded-lg border px-3 text-sm has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-gold", on ? "border-gold bg-gold/10" : "border-border text-muted-foreground")}>
                <input type="checkbox" className="sr-only" checked={on} onChange={() => setKinds((ks) => (on ? ks.filter((x) => x !== k) : [...ks, k]))} />
                {TYPES[k].plural}
              </label>
            );
          })}
        </div>
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-3">
        <div>
          <Label htmlFor={`${id}-p`}>Phone</Label>
          <Input id={`${id}-p`} className="mt-1.5" type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="078 123 4567" />
        </div>
        <div>
          <Label htmlFor={`${id}-w`}>WhatsApp (optional)</Label>
          <Input id={`${id}-w`} className="mt-1.5" type="tel" inputMode="tel" value={wa} onChange={(e) => setWa(e.target.value)} placeholder="078 123 4567" />
        </div>
        <div>
          <Label htmlFor={`${id}-m`}>MoMo merchant code (optional)</Label>
          <Input id={`${id}-m`} className="mt-1.5" inputMode="numeric" value={merchant} onChange={(e) => setMerchant(e.target.value.replace(/\D/g, ""))} maxLength={8} />
        </div>
      </div>
      {error && <p className="rounded-lg bg-destructive/15 px-3 py-2 text-sm text-red-800 dark:text-red-200" role="alert">{error}</p>}
      <div className="flex gap-2">
        <Button type="submit" variant="gold" disabled={busy}>{busy && <Loader2 className="animate-spin" aria-hidden="true" />}{operator ? "Save details" : "Make operator"}</Button>
        {onDone && <Button type="button" variant="ghost" onClick={onDone}>Cancel</Button>}
      </div>
    </form>
  );
}
