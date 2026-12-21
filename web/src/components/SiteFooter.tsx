import { Link } from "react-router-dom";
import { LogoMark } from "@/components/Logo";
import { useUser } from "@/hooks/use-store";
import { CONTACT_EMAIL } from "@/lib/constants";
import { cn } from "@/lib/utils";

export function SiteFooter({ flush }: { flush?: boolean }) {
  const user = useUser();
  const cols = [
    {
      title: "Explore",
      links: [
        { to: "/explore?type=event", label: "Events" },
        { to: "/explore?type=place", label: "Places" },
        { to: "/explore?type=item", label: "Shop" },
        { to: "/map", label: "Map" },
        { to: "/trip", label: "My trip" },
      ],
    },
    {
      title: "For operators",
      links: [
        { to: "/post", label: "Post a listing" },
        { to: "/account/operator", label: "Become an operator" },
      ],
    },
    {
      title: "Account",
      links: [
        ...(user ? [{ to: "/account", label: "My account" }] : [{ to: "/login", label: "Sign in" }, { to: "/login?mode=signup", label: "Create an account" }]),
        { to: "/privacy", label: "Privacy policy" },
      ],
    },
  ];
  return (
    <footer className={cn("bg-background", !flush && "mt-12 border-t border-border md:mt-20")}>
      <div className="container grid grid-cols-2 gap-x-6 gap-y-8 pb-6 pt-10 md:pt-14 sm:grid-cols-3 lg:grid-cols-[1.4fr_1fr_1fr_1fr]">
        <div className="col-span-2 max-w-xs sm:col-span-3 lg:col-span-1">
          <Link to={user ? "/home" : "/"} className="-ml-1.5 inline-flex min-h-11 min-w-11 items-center gap-2 px-1.5 font-bold text-foreground" aria-label="Epiphany home">
            <LogoMark className="h-8 w-8" />
          </Link>
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
            Events, places to visit and things to buy from local makers across Rwanda.
          </p>
          {CONTACT_EMAIL && (
            <p className="mt-2 text-sm text-muted-foreground">
              Contact us: <a href={`mailto:${CONTACT_EMAIL}`} className="inline-flex min-h-11 items-center font-medium text-gold hover:underline">{CONTACT_EMAIL}</a>
            </p>
          )}
        </div>
        {/* On phones: Explore on the left, the two shorter columns stacked on the right, so no column sits alone. */}
        <FooterCol {...cols[0]} />
        <div className="space-y-8 sm:contents sm:space-y-0">
          <FooterCol {...cols[1]} />
          <FooterCol {...cols[2]} />
        </div>
      </div>
      <div className="border-t border-border">
        <div className="container flex flex-col gap-1 py-5 text-xs text-muted-foreground sm:flex-row sm:justify-between">
          <p>&copy; {new Date().getFullYear()} Epiphany. Kigali, Rwanda.</p>
          <p>Prices in Rwandan francs (RWF). Pay operators directly.</p>
        </div>
      </div>
      {/* Decoration, clipped by the bottom edge. Hidden from screen readers: the copyright line already names Epiphany. */}
      <div className="container overflow-hidden pt-10">
        <span
          aria-hidden="true"
          className="block select-none translate-y-[0.14em] text-[22vw] font-bold leading-[0.78] tracking-[-0.05em] text-foreground/[0.07] lg:text-[length:min(22vw,16rem)]"
        >
          Epiphany
        </span>
      </div>
    </footer>
  );
}

function FooterCol({ title, links }: { title: string; links: { to: string; label: string }[] }) {
  return (
    <nav aria-label={title}>
      <h2 className="text-sm font-semibold text-foreground">{title}</h2>
      <ul className="mt-2">
        {links.map((l) => (
          <li key={l.label}>
            <Link to={l.to} className="inline-flex min-h-11 min-w-11 items-center text-sm text-muted-foreground hover:text-foreground">
              {l.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
