import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { ArrowLeft, LogIn } from "lucide-react";
import { Wordmark } from "@/components/Logo";
import { useUser } from "@/hooks/use-store";
import { initials } from "@/lib/format";
import { cn } from "@/lib/utils";

interface SiteHeaderProps {
  /** Show a back button on mobile (detail pages). */
  back?: boolean;
}

const navLink = (active: boolean) =>
  cn(
    "relative rounded-lg px-3 py-2 text-sm font-medium text-white/85 transition-colors hover:bg-white/10 hover:text-white",
    active && "bg-white/10 text-white after:absolute after:inset-x-3 after:-bottom-[13px] after:h-0.5 after:rounded-full after:bg-gold",
  );

export function SiteHeader({ back }: SiteHeaderProps) {
  const user = useUser();
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const type = new URLSearchParams(search).get("type");
  const onLogin = pathname === "/login";
  const loginHref = `/login?next=${encodeURIComponent(pathname + search)}`;

  const links = [
    ...(user ? [{ to: "/home", label: "Home", active: pathname === "/home" }] : []),
    { to: "/explore?type=event", label: "Events", active: pathname === "/explore" && type === "event" },
    { to: "/explore?type=place", label: "Places", active: pathname === "/explore" && type === "place" },
    { to: "/explore?type=item", label: "Shop", active: pathname === "/explore" && type === "item" },
    { to: "/map", label: "Map", active: pathname === "/map" },
    { to: "/post", label: "Post a listing", active: pathname.startsWith("/post") },
  ];

  return (
    <header className="sticky top-0 z-40 bg-primary text-primary-foreground shadow-[0_1px_0_hsl(var(--gold)/0.15)]">
      <div className="container flex h-16 items-center gap-2">
        {back && (
          <button
            type="button"
            onClick={() => (window.history.length > 1 ? navigate(-1) : navigate(user ? "/home" : "/"))}
            className="-ml-2 inline-flex h-10 w-10 items-center justify-center rounded-lg hover:bg-white/10 md:hidden"
            aria-label="Go back"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
        )}
        <Link to={user ? "/home" : "/"} className="-ml-1 rounded-lg px-1 py-1" aria-label="Epiphany home">
          <Wordmark />
        </Link>

        <nav aria-label="Main" className="ml-6 hidden flex-1 items-center gap-1 md:flex">
          {links.map((l) => (
            <NavLink key={l.label} to={l.to} className={() => navLink(l.active)} aria-current={l.active ? "page" : undefined} end>
              {l.label}
            </NavLink>
          ))}
        </nav>

        <div className="ml-auto flex items-center gap-2 md:ml-0">
          {user ? (
            <Link
              to="/account"
              className={cn(
                "flex items-center gap-2 rounded-full py-1 pl-1 pr-1 text-sm font-medium hover:bg-white/10 md:pr-3",
                pathname.startsWith("/account") && "bg-white/10",
              )}
              aria-label={`Your account, ${user.name}`}
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-gold text-xs font-bold text-gold-foreground">
                {initials(user.name)}
              </span>
              <span className="hidden max-w-[9rem] truncate md:inline">{user.name.split(" ")[0]}</span>
            </Link>
          ) : (
            !onLogin && (
              <Link
                to={loginHref}
                className="inline-flex h-9 items-center gap-2 rounded-lg bg-gold px-4 text-sm font-semibold text-gold-foreground hover:bg-gold/90"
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
