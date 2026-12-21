import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Compass, LocateFixed, MapPin, MessageCircle, ShoppingBag, Smartphone, Ticket, Loader2 } from "lucide-react";
import { DiscoverRows, glassPanel, photoScrim } from "@/components/DiscoverRows";
import { Layout } from "@/components/Layout";
import { CostLine } from "@/components/ListingCard";
import { ListingImage } from "@/components/ListingImage";
import { SearchBar } from "@/components/SearchBar";
import { Button } from "@/components/ui/button";
import { useMediaQuery, usePosition, useStoreQuery } from "@/hooks/use-store";
import { listListings } from "@/lib/store";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

const quick = [
  { to: "/explore?type=event", label: "Events", icon: Ticket },
  { to: "/explore?type=place", label: "Places", icon: MapPin },
  { to: "/explore?type=item", label: "Shop", icon: ShoppingBag },
];

/**
 * The only categories the hero may show. A list of what is allowed, never of
 * what isn't: without it the hero put a grave at the Kigali Genocide Memorial
 * under "Find what's on in Rwanda". A new category stays out until someone
 * adds it here, so the worst case is a missing photo.
 */
const SHOWCASE = new Set(["Nature & parks", "Day trips", "Museums & galleries", "Markets", "Landmarks", "Music", "Sports"]);

/** Where an element sits on screen before the flight moves it. Its transform starts from the top left, so taking the shift off is enough. */
function atRest(el: HTMLElement) {
  const r = el.getBoundingClientRect();
  const m = new DOMMatrixReadOnly(getComputedStyle(el).transform);
  return { left: r.left - m.e, top: r.top - m.f, width: el.offsetWidth };
}

/** Desktop half of the hero: four real listings in turn. `onShow` reports the one on screen, so the row below can open it. */
function HeroShowcase({ onShow }: { onShow: (id: string) => void }) {
  const { pos } = usePosition();
  const { data, loading } = useStoreQuery(() => listListings(), []);
  const still = useMediaQuery("(prefers-reduced-motion: reduce)");
  const [index, setIndex] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const items = (data ?? []).filter((l) => l.image && SHOWCASE.has(l.category)).slice(0, 4);
  const count = items.length;
  const current = items[index] ?? items[0];
  const currentId = current?.id;

  useEffect(() => {
    if (still || count < 2) return;
    const timer = setInterval(() => {
      const el = box.current;
      // Hold while someone is on the panel, so the link can't change under them, and
      // once it starts to scroll away, so the row below stays on what they last saw.
      if (!el || el.matches(":hover, :focus-within") || atRest(el).top < 0) return;
      setIndex((i) => (i + 1) % count);
    }, 5000);
    return () => clearInterval(timer);
  }, [still, count]);

  useEffect(() => {
    if (currentId) onShow(currentId);
  }, [currentId, onShow]);

  // The way from this panel to its open card in the row below, as CSS variables
  // for the scroll animation in index.css (.hero-fly). The gap between the two
  // doesn't change on scroll, so this runs only when the card or the page does.
  useLayoutEffect(() => {
    const measure = () => {
      const panel = box.current;
      if (!panel) return;
      // Only write what changed, so a measurement can never set off another one.
      const set = (name: string, value: string) => {
        if (panel.style.getPropertyValue(name) !== value) panel.style.setProperty(name, value);
      };
      const target = document.querySelector("[data-hero-target]");
      if (!target) {
        // All three: a leftover --fly-y would still send the panel down the page.
        for (const name of ["--fly-x", "--fly-y", "--fly-scale"]) panel.style.removeProperty(name);
        return;
      }
      // A card that has just been opened is still narrow. Wait until it has grown.
      const growing = target.getAnimations();
      if (growing.length) {
        void Promise.allSettled(growing.map((g) => g.finished)).then(measure);
        return;
      }
      const a = atRest(panel);
      const b = target.getBoundingClientRect();
      if (!a.width || !b.width) return;
      set("--fly-x", `${Math.round(b.left - a.left)}px`);
      set("--fly-y", `${Math.round(b.top - a.top)}px`);
      set("--fly-scale", (b.width / a.width).toFixed(4));
    };
    measure();
    const seen = new MutationObserver(measure);
    seen.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-hero-target"] });
    const sized = new ResizeObserver(measure);
    sized.observe(document.documentElement);
    window.addEventListener("resize", measure);
    return () => {
      seen.disconnect();
      sized.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);

  if (!loading && !current) return null;
  return (
    <div ref={box} className="hero-fly relative hidden h-[380px] overflow-hidden rounded-3xl bg-muted lg:block xl:h-[420px]">
      {items.map((l, i) => (
        <ListingImage
          key={l.id}
          listing={l}
          sizes="(min-width: 1280px) 570px, 40vw"
          eager={i === 0}
          alt=""
          className={cn("absolute inset-0 h-full w-full transition-opacity duration-700", l === current ? "opacity-100" : "opacity-0")}
        />
      ))}
      {current && (
        <>
          <div className={photoScrim} aria-hidden="true" />
          <div key={current.id} className="absolute inset-x-3 bottom-3 animate-in fade-in-0 duration-300">
            <Link to={`/listing/${encodeURIComponent(current.id)}`} className={cn(glassPanel, "hero-caption pointer-events-auto focus-visible:outline-white")}>
              <p className="truncate text-lg font-semibold leading-snug text-white">{current.title}</p>
              <CostLine listing={current} pos={pos} onPhoto />
            </Link>
          </div>
        </>
      )}
    </div>
  );
}

export default function Landing() {
  const navigate = useNavigate();
  // In JS, not a hidden class: a hidden image is still downloaded, and phones must not pay for this.
  const wide = useMediaQuery("(min-width: 1024px)");
  const [shownId, setShownId] = useState<string | null>(null);
  const { pos, locating, toggle } = usePosition();

  const nearMe = async () => {
    if (pos) return navigate("/explore?near=1");
    const p = await toggle();
    if (p) navigate("/explore?near=1");
    else toast.error("We couldn't get your location", { description: "Allow location for this site in your browser settings, then try again." });
  };

  return (
    <Layout flushFooter>
      {/* Hero: the headline, the search and the three ways in, on the page
          background. The header turns into a compact search once the search
          below (data-search-anchor) scrolls behind it; see SiteHeader. */}
      <section className="border-b border-border bg-background">
        <div className="container grid items-center gap-10 pb-12 pt-8 md:pb-16 md:pt-12 lg:grid-cols-[1.05fr_0.95fr]">
          <div className="max-w-3xl">
            <h1 className="text-[2.1rem] font-bold leading-[1.05] tracking-[-0.03em] text-foreground sm:text-5xl lg:text-6xl xl:text-7xl">
              Find what's on<br />in Rwanda
            </h1>
            <p className="mt-4 max-w-lg md:mt-6 text-base leading-relaxed text-muted-foreground md:text-lg">
              Events, places to visit and things made by local makers, in one place. Browse and search freely. Sign in when you want the full details, or to register, book or order.
            </p>
            <div data-search-anchor>
              <SearchBar size="lg" className="mt-7 max-w-xl md:mt-10" />
            </div>
            <nav aria-label="Browse" className="mt-4 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
              {quick.map(({ to, label, icon: Icon }) => (
                <Link
                  key={label}
                  to={to}
                  className="inline-flex h-11 items-center gap-2 rounded-full border border-border bg-card px-4 text-sm font-medium text-foreground hover:border-primary"
                >
                  <Icon className="h-4 w-4 text-gold" aria-hidden="true" />
                  {label}
                </Link>
              ))}
              <button
                type="button"
                onClick={nearMe}
                disabled={locating}
                className="inline-flex h-11 items-center gap-2 rounded-full border border-border bg-card px-4 text-sm font-medium text-foreground hover:border-primary disabled:opacity-70"
              >
                {locating ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <LocateFixed className="h-4 w-4 text-gold" aria-hidden="true" />}
                {locating ? "Finding you..." : "Near me"}
              </button>
            </nav>
          </div>
          {wide && <HeroShowcase onShow={setShownId} />}
        </div>
      </section>

      <div className="container space-y-16 py-10 md:py-16">
        <DiscoverRows openId={shownId} />
      </div>

      {/* The two bands below keep the same colour in both themes: the page flips,
          the brand does not. So nothing inside them may use a theme token whose
          value changes between themes, or it will vanish in one of them. */}

      {/* What a visitor can expect: real, short, practical. */}
      <section aria-labelledby="how-visitors" className="bg-gold py-14 text-gold-foreground md:py-20">
        <div className="container">
          <h2 id="how-visitors" className="text-xl font-bold tracking-tight md:text-2xl">How booking works</h2>
          <ul className="mt-6 grid gap-6 md:grid-cols-3">
            <li className="flex gap-4">
              <Compass className="mt-0.5 h-6 w-6 shrink-0 text-[hsl(217_77%_32%)]" aria-hidden="true" />
              <div>
                <h3 className="font-semibold">Look around first</h3>
                <p className="mt-1 text-sm leading-relaxed text-black/80">No account needed to browse and search. Sign in to see full details, use the map, book or order.</p>
              </div>
            </li>
            <li className="flex gap-4">
              <Smartphone className="mt-0.5 h-6 w-6 shrink-0 text-[hsl(217_77%_32%)]" aria-hidden="true" />
              <div>
                <h3 className="font-semibold">Pay the operator directly</h3>
                <p className="mt-1 text-sm leading-relaxed text-black/80">You get a booking code. Where the operator has a MoMo merchant code, one tap dials it. Epiphany never holds your money.</p>
              </div>
            </li>
            <li className="flex gap-4">
              <MessageCircle className="mt-0.5 h-6 w-6 shrink-0 text-[hsl(217_77%_32%)]" aria-hidden="true" />
              <div>
                <h3 className="font-semibold">Talk on WhatsApp</h3>
                <p className="mt-1 text-sm leading-relaxed text-black/80">Operators who use WhatsApp get a button on their listing, so you can ask questions before or after you book.</p>
              </div>
            </li>
          </ul>
        </div>
      </section>

      {/* For operators: a real sequence, so it is numbered. */}
      <section aria-labelledby="for-operators" className="relative overflow-hidden bg-[hsl(217_77%_32%)] py-14 text-white md:py-20">
        <div className="rw-pattern pointer-events-none absolute inset-0" aria-hidden="true" />
        <div className="container relative">
          <div className="grid gap-8 lg:grid-cols-2 lg:items-center">
            <div>
              <h2 id="for-operators" className="text-2xl font-bold tracking-tight md:text-3xl">Run events, a place or a shop? Post it for free.</h2>
              <p className="mt-3 max-w-lg leading-relaxed text-white/90">
                People find you here, book or order, then reach you on WhatsApp or pay you with MoMo. An automatic check reads every listing and puts it live in seconds when it passes.
              </p>
              <div className="mt-6 flex flex-wrap gap-3">
                <Button asChild variant="gold" size="lg"><Link to="/post">Post a listing</Link></Button>
                <Button asChild variant="outline" size="lg" className="border-white/40 text-white hover:bg-white/10"><Link to="/account/operator">See how it works</Link></Button>
              </div>
              <p className="mt-4 text-sm text-white/75">
                What we keep and why: <Link to="/privacy" className="inline-flex min-h-11 items-center font-medium text-white underline underline-offset-2 hover:text-white/90">privacy policy</Link>
              </p>
            </div>
            <ol className="grid gap-3 sm:grid-cols-2">
              {[
                ["Create an account", "One account for booking and posting."],
                ["Become an operator", "Business name, phone, WhatsApp and an optional MoMo merchant code."],
                ["Post your listing", "Pick event, place or item, add a photo and drop a pin on the map."],
                ["Pass the check", "Live straight away if it passes. Clear fixes if it doesn't."],
              ].map(([t, d], i) => (
                <li key={t} className="rounded-xl bg-white/10 p-4 backdrop-blur">
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-gold text-sm font-bold text-gold-foreground">{i + 1}</span>
                  <h3 className="mt-3 font-semibold">{t}</h3>
                  <p className="mt-1 text-sm text-white/85">{d}</p>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </section>
    </Layout>
  );
}
