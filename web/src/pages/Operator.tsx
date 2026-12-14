import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Loader2, MapPin, MessageCircle, ShoppingBag, Smartphone, Ticket } from "lucide-react";
import { toast } from "sonner";
import { useGoBack } from "@/components/BackButton";
import { Layout, PageHeader } from "@/components/Layout";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useUser } from "@/hooks/use-store";
import { fmtPhone, normalisePhone } from "@/lib/format";
import { saveOperatorProfile } from "@/lib/store";
import type { ListingType } from "@/lib/types";
import { cn } from "@/lib/utils";

const KINDS: { k: ListingType; title: string; text: string; icon: typeof Ticket }[] = [
  { k: "event", title: "Events", text: "Concerts, classes, matches, markets", icon: Ticket },
  { k: "place", title: "A place", text: "Restaurant, gallery, hotel, park", icon: MapPin },
  { k: "item", title: "Things to sell", text: "Crafts, clothes, coffee, anything", icon: ShoppingBag },
];

type Errors = Partial<Record<"business" | "kinds" | "phone" | "whatsapp" | "merchant" | "terms", string>>;

export default function Operator() {
  const user = useUser()!;
  const navigate = useNavigate();
  const goBack = useGoBack("/account");
  const o = user.operator;
  const [business, setBusiness] = useState(o?.business ?? "");
  const [kinds, setKinds] = useState<ListingType[]>(o?.kinds ?? []);
  const [phone, setPhone] = useState(o ? fmtPhone(o.phone) : "");
  const [usesWa, setUsesWa] = useState(o ? !!o.whatsapp : true);
  const [waSame, setWaSame] = useState(o ? !o.whatsapp || o.whatsapp === o.phone : true);
  const [wa, setWa] = useState(o?.whatsapp && o.whatsapp !== o.phone ? fmtPhone(o.whatsapp) : "");
  const [merchant, setMerchant] = useState(o?.merchantCode ?? "");
  const [terms, setTerms] = useState(!!o);
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);

  const toggleKind = (k: ListingType) => setKinds((ks) => (ks.includes(k) ? ks.filter((x) => x !== k) : [...ks, k]));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const errs: Errors = {};
    const p = normalisePhone(phone);
    const w = usesWa ? (waSame ? p : normalisePhone(wa)) : null;
    if (business.trim().length < 2) errs.business = "Enter the name people know you by.";
    if (!kinds.length) errs.kinds = "Choose at least one thing you'll post.";
    if (!p) errs.phone = "Enter a Rwandan mobile number, like 078 123 4567.";
    if (usesWa && !waSame && !w) errs.whatsapp = "Enter your WhatsApp number, like 078 123 4567.";
    if (merchant.trim() && !/^\d{4,8}$/.test(merchant.trim())) errs.merchant = "A MoMo merchant code is 4 to 8 digits. Leave it empty if you don't have one.";
    if (!terms) errs.terms = "Tick the box to agree to the operator rules.";
    setErrors(errs);
    if (Object.keys(errs).length) {
      const first = Object.keys(errs)[0];
      document.getElementById(`op-${first}`)?.focus();
      return;
    }
    setBusy(true);
    try {
      await saveOperatorProfile(user.id, { business: business.trim(), kinds, phone: p!, whatsapp: w, merchantCode: merchant.trim() || null });
      toast.success(o ? "Operator details saved" : "You're an operator", { description: o ? undefined : "Now post your first listing." });
      // New operators go on to post; edits return to where they came from (account, or the post form).
      if (o) goBack({ replace: true });
      else navigate("/post", { replace: true });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "That didn't save. Try again.");
      setBusy(false);
    }
  };

  const err = (k: keyof Errors) =>
    errors[k] ? <p id={`op-${k}-err`} className="mt-1.5 text-sm text-red-700 dark:text-red-300" role="alert">{errors[k]}</p> : null;

  return (
    <Layout title={o ? "Operator details" : "Become an operator"} back="/account">
      <PageHeader
        title={o ? "Operator details" : "Become an operator"}
        subtitle={o ? "Changes show on all your listings." : "Tell people who you are and how to reach you. It takes about two minutes."}
      />
      <div className="container py-8 md:py-12">
        <form onSubmit={submit} noValidate className="mx-auto max-w-2xl space-y-8">
          <section className="space-y-5 rounded-2xl border border-border bg-card p-5 md:p-8" aria-labelledby="biz">
            <h2 id="biz" className="text-lg font-semibold">Your business</h2>
            <div>
              <Label htmlFor="op-business">Business or organiser name</Label>
              <Input id="op-business" className="mt-1.5" value={business} onChange={(e) => setBusiness(e.target.value)} placeholder="e.g. Kigali Jazz Nights" autoComplete="organization" aria-invalid={!!errors.business} aria-describedby={errors.business ? "op-business-err" : undefined} />
              <p className="mt-1.5 text-xs text-muted-foreground">Shown on your listings.</p>
              {err("business")}
            </div>
            <fieldset>
              <legend className="text-sm font-medium">What will you post?</legend>
              <p className="text-xs text-muted-foreground">Choose all that apply.</p>
              <div id="op-kinds" tabIndex={-1} className="mt-3 grid gap-2 outline-none sm:grid-cols-3">
                {KINDS.map(({ k, title, text, icon: Icon }) => {
                  const on = kinds.includes(k);
                  return (
                    <label
                      key={k}
                      className={cn(
                        "flex cursor-pointer gap-3 rounded-xl border p-3 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-gold sm:flex-col",
                        on ? "border-gold bg-gold/10" : "border-border hover:border-muted-foreground",
                      )}
                    >
                      <input type="checkbox" className="sr-only" checked={on} onChange={() => toggleKind(k)} />
                      <Icon className={cn("h-5 w-5 shrink-0", on ? "text-gold" : "text-muted-foreground")} aria-hidden="true" />
                      <span>
                        <span className="block font-medium">{title}</span>
                        <span className="block text-xs text-muted-foreground">{text}</span>
                      </span>
                    </label>
                  );
                })}
              </div>
              {err("kinds")}
            </fieldset>
          </section>

          <section className="space-y-5 rounded-2xl border border-border bg-card p-5 md:p-8" aria-labelledby="contact">
            <h2 id="contact" className="text-lg font-semibold">How people reach you</h2>
            <div>
              <Label htmlFor="op-phone">Phone number</Label>
              <Input id="op-phone" className="mt-1.5" type="tel" inputMode="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="078 123 4567" aria-invalid={!!errors.phone} aria-describedby={errors.phone ? "op-phone-err" : undefined} />
              <p className="mt-1.5 text-xs text-muted-foreground">Not shown publicly. We use it if there's a problem with a listing.</p>
              {err("phone")}
            </div>

            <div className="rounded-xl border border-border p-4">
              <div className="flex items-center justify-between gap-4">
                <Label htmlFor="op-wa-toggle" className="flex items-center gap-3">
                  <MessageCircle className="h-5 w-5 text-whatsapp" aria-hidden="true" />
                  <span>
                    <span className="block font-medium">I use WhatsApp</span>
                    <span className="block text-xs font-normal text-muted-foreground">Adds a WhatsApp button to your listings.</span>
                  </span>
                </Label>
                <Switch id="op-wa-toggle" checked={usesWa} onCheckedChange={setUsesWa} />
              </div>
              {usesWa && (
                <div className="mt-4 space-y-3 border-t border-border pt-4">
                  <label className="flex items-center gap-3 text-sm">
                    <Checkbox checked={waSame} onCheckedChange={(v) => setWaSame(v === true)} />
                    Same number as my phone
                  </label>
                  {!waSame && (
                    <div>
                      <Label htmlFor="op-whatsapp">WhatsApp number</Label>
                      <Input id="op-whatsapp" className="mt-1.5" type="tel" inputMode="tel" value={wa} onChange={(e) => setWa(e.target.value)} placeholder="078 123 4567" aria-invalid={!!errors.whatsapp} aria-describedby={errors.whatsapp ? "op-whatsapp-err" : undefined} />
                      {err("whatsapp")}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div>
              <Label htmlFor="op-merchant" className="flex items-center gap-2">
                <Smartphone className="h-4 w-4 text-gold" aria-hidden="true" /> MoMo merchant code <span className="font-normal text-muted-foreground">(optional)</span>
              </Label>
              <Input id="op-merchant" className="mt-1.5" inputMode="numeric" value={merchant} onChange={(e) => setMerchant(e.target.value.replace(/\D/g, ""))} maxLength={8} placeholder="e.g. 123456" aria-invalid={!!errors.merchant} aria-describedby={errors.merchant ? "op-merchant-err" : "op-merchant-help"} />
              <p id="op-merchant-help" className="mt-1.5 text-xs text-muted-foreground">With a MoMo Pay merchant code, buyers get a button that dials *182*8*1*your code#. Payments go straight to you.</p>
              {err("merchant")}
            </div>
          </section>

          <div>
            <div className="flex items-start gap-3">
              <Checkbox id="op-terms" checked={terms} onCheckedChange={(v) => setTerms(v === true)} className="mt-0.5" aria-invalid={!!errors.terms} />
              <Label htmlFor="op-terms" className="font-normal leading-relaxed">
                I'll only post real events, places and goods, and keep my details up to date. I've read the{" "}
                <Link to="/privacy" target="_blank" className="font-medium text-gold underline">privacy policy</Link>.
              </Label>
            </div>
            {err("terms")}
          </div>

          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <Button type="button" variant="ghost" size="lg" onClick={() => goBack()}>Cancel</Button>
            <Button type="submit" variant="gold" size="lg" disabled={busy}>
              {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
              {o ? "Save details" : "Become an operator"}
            </Button>
          </div>
        </form>
      </div>
    </Layout>
  );
}
