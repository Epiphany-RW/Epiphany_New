import { Link, useNavigate } from "react-router-dom";
import { Compass, LocateFixed, MapPin, MessageCircle, ShoppingBag, Smartphone, Ticket, Loader2 } from "lucide-react";
import { DiscoverRows } from "@/components/DiscoverRows";
import { Layout } from "@/components/Layout";
import { SearchBar } from "@/components/SearchBar";
import { Button } from "@/components/ui/button";
import { usePosition } from "@/hooks/use-store";
import { toast } from "sonner";

const HERO = {
  src: "/images/places/vnp.webp",
  small: "/images/places/vnp-640.webp",
  place: "Volcanoes National Park, Musanze",
  author: "Nina R",
  license: "CC BY 2.0",
  licenseUrl: "https://creativecommons.org/licenses/by/2.0",
  sourceUrl: "https://commons.wikimedia.org/wiki/File:Volcanoes_National_Park_Rwanda.jpg",
};

const quick = [
  { to: "/explore?type=event", label: "Events", icon: Ticket },
  { to: "/explore?type=place", label: "Places", icon: MapPin },
  { to: "/explore?type=item", label: "Shop", icon: ShoppingBag },
];

export default function Landing() {
  const navigate = useNavigate();
  const { pos, locating, toggle } = usePosition();

  const nearMe = async () => {
    if (pos) return navigate("/explore?near=1");
    const p = await toggle();
    if (p) navigate("/explore?near=1");
    else toast.error("We couldn't get your location", { description: "Allow location for this site in your browser settings, then try again." });
  };

  return (
    <Layout>
      {/* Hero: a real photo, the search, and the three ways in. */}
      {/* "dark": white text over the photo in both themes. */}
      <section className="dark relative isolate overflow-hidden bg-primary">
        <img
          src={HERO.src}
          srcSet={`${HERO.small} 640w, ${HERO.src} 1200w`}
          sizes="100vw"
          alt=""
          {...{ fetchpriority: "high" }}
          className="absolute inset-0 -z-10 h-full w-full object-cover"
        />
        <div className="absolute inset-0 -z-10 bg-gradient-to-b from-background/70 via-background/55 to-background md:bg-gradient-to-r md:from-background/90 md:via-background/60 md:to-background/10" aria-hidden="true" />
        <div className="container pb-10 pt-12 md:pb-24 md:pt-24">
          <div className="max-w-3xl animate-slide-up">
            <h1 className="text-[2.15rem] font-bold leading-[1.1] tracking-tight text-white sm:text-5xl md:text-6xl">
              Find what's on in Rwanda
            </h1>
            <p className="mt-4 max-w-xl text-base leading-relaxed text-white/90 md:text-lg">
              Events, places to visit and things made by local makers, in one place. Browse freely and sign in only when you want to register, book or order.
            </p>
            <SearchBar size="lg" className="mt-6 max-w-xl" />
            <nav aria-label="Browse" className="mt-4 flex flex-wrap gap-2">
              {quick.map(({ to, label, icon: Icon }) => (
                <Link
                  key={label}
                  to={to}
                  className="inline-flex h-10 items-center gap-2 rounded-full border border-white/25 bg-background/40 px-4 text-sm font-medium text-white backdrop-blur hover:bg-background/60"
                >
                  <Icon className="h-4 w-4 text-gold" aria-hidden="true" />
                  {label}
                </Link>
              ))}
              <button
                type="button"
                onClick={nearMe}
                disabled={locating}
                className="inline-flex h-10 items-center gap-2 rounded-full border border-white/25 bg-background/40 px-4 text-sm font-medium text-white backdrop-blur hover:bg-background/60 disabled:opacity-70"
              >
                {locating ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <LocateFixed className="h-4 w-4 text-gold" aria-hidden="true" />}
                {locating ? "Finding you..." : "Near me"}
              </button>
            </nav>
          </div>
        </div>
        <p className="container pb-3 text-right text-[11px] text-white/70">
          {HERO.place}. Photo:{" "}
          <a href={HERO.sourceUrl} target="_blank" rel="noopener noreferrer" className="underline hover:text-white">{HERO.author}</a>,{" "}
          <a href={HERO.licenseUrl} target="_blank" rel="noopener noreferrer" className="underline hover:text-white">{HERO.license}</a>
        </p>
      </section>

      <div className="container space-y-16 py-10 md:py-16">
        <DiscoverRows />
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
                <p className="mt-1 text-sm leading-relaxed text-black/80">No account needed to browse, search or use the map. You sign in only to register, book or order.</p>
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
                <Button asChild variant="outline" size="lg" className="border-white/40 text-white hover:bg-white/10"><Link to="/privacy">How we use your data</Link></Button>
              </div>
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
