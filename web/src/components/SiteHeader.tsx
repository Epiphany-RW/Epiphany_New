import { useEffect, useState } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { LogIn, Search } from "lucide-react";
import { ThemeMenu } from "@/components/ThemeToggle";
import { BackButton } from "@/components/BackButton";
import { LogoMark, Wordmark } from "@/components/Logo";
import { useUser } from "@/hooks/use-store";
import { initials } from "@/lib/format";
import { cn } from "@/lib/utils";

interface SiteHeaderProps {
  /**
   * Child pages (a listing, the map, account settings, the post form): a back
   * control on every screen size. A string is the parent page to go to when
   * there's no earlier page in the app (opened from a shared link).
   */
  back?: boolean | string | { to: string; direct: true };
}

/** Height of the header bar (h-16). */
const HEADER_PX = 64;

/**
 * Scroll state for the header, from one scroll listener and one
 * IntersectionObserver.
 * - glass: the page has scrolled, so the header needs its blurred background.
 * - collapsed: the page's own search (marked data-search-anchor) has gone up
 *   behind the header, so the header shows its compact search pill. A page
 *   with no anchor collapses as soon as it scrolls.
 */
function useHeaderScroll(pathname: string) {
  const [glass, setGlass] = useState(false);
  // null: this page has no search anchor.
  const [searchGone, setSearchGone] = useState<boolean | null>(null);

  useEffect(() => {
    let frame = 0;
    const read = () => {
      frame = 0;
      setGlass(window.scrollY > 8);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(read);
    };
    read();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(frame);
    };
  }, []);

  useEffect(() => {
    const anchor = document.querySelector("[data-search-anchor]");
    if (!anchor) {
      setSearchGone(null);
      return;
    }
    // Gone means above the header line, not below the fold on a short screen.
    const io = new IntersectionObserver(
      ([entry]) => setSearchGone(!entry.isIntersecting && entry.boundingClientRect.top < HEADER_PX),
      { rootMargin: `-${HEADER_PX}px 0px 0px 0px` },
    );
    io.observe(anchor);
    return () => io.disconnect();
  }, [pathname]);

  return { glass, collapsed: searchGone ?? glass };
}

const navLink = (active: boolean) =>
  cn(
    "relative rounded-lg px-3 py-2 text-sm font-medium text-foreground/85 transition-colors hover:bg-secondary hover:text-foreground",
    active && "bg-secondary text-foreground after:absolute after:inset-x-3 after:-bottom-[13px] after:h-0.5 after:rounded-full after:bg-gold",
  );

export function SiteHeader({ back }: SiteHeaderProps) {
  const user = useUser();
  const { pathname, search } = useLocation();
  const { glass, collapsed } = useHeaderScroll(pathname);
  const type = new URLSearchParams(search).get("type");
  const onLogin = pathname === "/login";
  const loginHref = `/login?next=${encodeURIComponent(pathname + search)}`;

  const links = [
    ...(user ? [{ to: "/home", label: "Home", active: pathname === "/home" }] : []),
    { to: "/explore?type=event", label: "Events", active: pathname === "/explore" && type === "event" },
    { to: "/explore?type=place", label: "Places", active: pathname === "/explore" && type === "place" },
    { to: "/explore?type=item", label: "Shop", active: pathname === "/explore" && type === "item" },
    { to: "/map", label: "Map", active: pathname === "/map" },
    { to: "/trip", label: "My trip", active: pathname.startsWith("/trip") },
    { to: "/post", label: "Post a listing", active: pathname.startsWith("/post") },
  ];

  return (
    // Transparent at the top of the page; a blurred sheet once anything scrolls under it.
    <header
      className={cn(
        "sticky top-0 z-40 border-b text-foreground transition-[background-color,border-color,backdrop-filter] duration-200",
        glass
          ? "border-border bg-background/80 backdrop-blur-xl supports-[backdrop-filter]:bg-background/65"
          : "border-transparent bg-transparent",
      )}
    >
      <div className="container flex h-16 items-center gap-2">
        {back && (
          <BackButton
            fallback={typeof back === "string" ? back : typeof back === "object" ? back.to : user ? "/home" : "/"}
            direct={typeof back === "object"}
            className="-ml-2 h-10 min-w-10 justify-center px-2 text-sm text-foreground/90 hover:bg-secondary hover:text-foreground md:mr-2 md:px-3"
            labelClassName="sr-only md:not-sr-only"
          />
        )}
        <Link to={user ? "/home" : "/"} className="-ml-1 shrink-0 rounded-lg px-1 py-1" aria-label="Epiphany home">
          {/* On a phone the name gives way to the mark while the search pill is showing. */}
          <Wordmark className={cn(collapsed && "max-sm:hidden")} />
          <LogoMark className={cn("hidden h-9 w-9", collapsed && "max-sm:block")} />
        </Link>

        {/* The nav links and the search pill share one slot between the logo and
            the controls on the right, so the pill takes the links' place and can
            never overlap the theme toggle or sign-in. */}
        <div className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)] items-center">
          <nav
            aria-label="Main"
            {...(collapsed ? { inert: "" } : {})}
            className={cn(
              "col-start-1 row-start-1 ml-6 hidden items-center gap-1 transition-opacity duration-200 motion-reduce:transition-none md:flex",
              collapsed && "pointer-events-none opacity-0",
            )}
          >
            {links.map((l) => (
              <NavLink key={l.label} to={l.to} className={() => navLink(l.active)} aria-current={l.active ? "page" : undefined} end>
                {l.label}
              </NavLink>
            ))}
          </nav>

          <div className="pointer-events-none col-start-1 row-start-1 flex flex-1 justify-center px-2">
            <Link
              to="/explore"
              aria-label="Search events, places and things to buy"
              aria-hidden={collapsed ? undefined : true}
              tabIndex={collapsed ? undefined : -1}
              className={cn(
                "flex h-11 min-w-0 max-w-full items-center gap-1 overflow-hidden rounded-full border border-border bg-card pl-2.5 pr-1.5 text-sm text-foreground shadow-sm transition-[opacity,transform] duration-200 ease-[cubic-bezier(0.2,0,0,1)] hover:border-primary motion-reduce:transition-none lg:gap-3 lg:pl-5",
                collapsed ? "pointer-events-auto translate-y-0 scale-100 opacity-100" : "pointer-events-none translate-y-2 scale-95 opacity-0",
                // A back button leaves no room for the word on a phone: just the round button.
                back && "max-sm:pl-1.5",
              )}
            >
              <span className={cn("truncate font-semibold", back && "max-sm:hidden")}>Search</span>
              <span className="hidden h-5 w-px shrink-0 bg-border lg:block" />
              <span className="hidden shrink-0 text-muted-foreground lg:block">Events, places, crafts</span>
              <span className="hidden h-5 w-px shrink-0 bg-border lg:block" />
              <span className="hidden shrink-0 text-muted-foreground lg:block">Anywhere in Rwanda</span>
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground lg:h-8 lg:w-8">
                <Search className="h-4 w-4" aria-hidden="true" />
              </span>
            </Link>
          </div>
        </div>

        <div className="ml-auto flex items-center gap-1 md:ml-0 md:gap-2">
          <ThemeMenu />
          {user ? (
            <Link
              to="/account"
              className={cn(
                "flex min-h-11 min-w-11 items-center gap-2 rounded-full py-1 pl-1.5 pr-1.5 text-sm font-medium hover:bg-secondary md:pr-3",
                pathname.startsWith("/account") && "bg-secondary",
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
