import { Link, NavLink, useLocation } from "react-router-dom";
import { LogIn } from "lucide-react";
import { ThemeMenu } from "@/components/ThemeToggle";
import { Wordmark } from "@/components/Logo";
import { useUser } from "@/hooks/use-store";
import { initials } from "@/lib/format";
import { cn } from "@/lib/utils";

const navLink = (active: boolean) =>
  cn(
    "relative whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium text-white/85 transition-colors hover:bg-white/10 hover:text-white",
    active && "bg-white/10 text-white after:absolute after:inset-x-3 after:-bottom-[13px] after:h-0.5 after:rounded-full after:bg-gold",
  );

/** The same header on every page; child pages put their Back row under it (see Layout). */
export function SiteHeader() {
  const user = useUser();
  const { pathname, search } = useLocation();
  const type = new URLSearchParams(search).get("type");
  const onLogin = pathname === "/login";
  const loginHref = `/login?next=${encodeURIComponent(pathname + search)}`;

  const links = [
    ...(user ? [{ to: "/home", label: "Home", active: pathname === "/home" }] : []),
    { to: "/explore", label: "Explore", active: pathname === "/explore" && !type },
    { to: "/explore?type=event", label: "Events", active: pathname === "/explore" && type === "event" },
    { to: "/explore?type=place", label: "Places", active: pathname === "/explore" && type === "place" },
    { to: "/explore?type=item", label: "Shop", active: pathname === "/explore" && type === "item" },
    { to: "/map", label: "Map", active: pathname === "/map" },
    { to: "/trip", label: "My trip", active: pathname === "/trip" },
    { to: "/post", label: "Post a listing", active: pathname.startsWith("/post") },
  ];

  return (
    // "dark": the blue bar keeps its look in light mode too (see index.css).
    <header className="dark sticky top-0 z-40 bg-primary text-primary-foreground shadow-[0_1px_0_hsl(var(--gold)/0.15)]">
      <div className="container flex h-16 items-center gap-2">
        <Link to={user ? "/home" : "/"} className="-ml-1 rounded-lg px-1 py-1" aria-label="Epiphany home">
          <Wordmark />
        </Link>

        <nav aria-label="Main" className="ml-4 hidden flex-1 items-center gap-0.5 lg:flex xl:ml-6 xl:gap-1">
          {links.map((l) => (
            <NavLink key={l.label} to={l.to} className={() => navLink(l.active)} aria-current={l.active ? "page" : undefined} end>
              {l.label}
            </NavLink>
          ))}
        </nav>

        <div className="ml-auto flex items-center gap-1 lg:ml-0 lg:gap-2">
          <ThemeMenu />
          {user ? (
            <Link
              to="/account"
              className={cn(
                "flex min-h-11 min-w-11 items-center gap-2 rounded-full py-1 pl-1.5 pr-1.5 text-sm font-medium hover:bg-white/10 lg:pr-3",
                pathname.startsWith("/account") && "bg-white/10",
              )}
              aria-label={`Your account, ${user.name}`}
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-gold text-xs font-bold text-gold-foreground">
                {initials(user.name)}
              </span>
              <span className="hidden max-w-[9rem] truncate lg:inline">{user.name.split(" ")[0]}</span>
            </Link>
          ) : (
            !onLogin && (
              <Link
                to={loginHref}
                className="inline-flex h-11 items-center gap-2 rounded-lg bg-gold px-4 text-sm font-semibold text-gold-foreground hover:bg-gold/90"
              >
                <LogIn className="h-4 w-4" aria-hidden="true" />
                Sign in
              </Link>
            )
          )}
        </div>
      </div>
    </header>
  );
}
