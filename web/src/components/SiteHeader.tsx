import { useEffect, useId, useRef, useState, type MouseEvent } from "react";
import { Link, useLocation } from "react-router-dom";
import { Menu, Search, User as UserIcon } from "lucide-react";
import { ThemeChoices } from "@/components/ThemeToggle";
import { LogoMark, Wordmark } from "@/components/Logo";
import { useUser } from "@/hooks/use-store";
import { initials } from "@/lib/format";
import type { User } from "@/lib/types";
import { cn } from "@/lib/utils";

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
    "relative inline-flex min-h-11 items-center whitespace-nowrap rounded-lg px-3 text-sm font-medium text-foreground/85 transition-colors hover:bg-secondary hover:text-foreground",
    active && "bg-secondary text-foreground after:absolute after:inset-x-3 after:-bottom-[10px] after:h-0.5 after:rounded-full after:bg-gold",
  );

const menuItem = "flex min-h-11 items-center px-4 text-sm text-foreground transition-colors hover:bg-accent";

interface AccountMenuProps {
  user: User | null;
  loginHref: string;
  pathname: string;
  /** On the sign-in page itself, so the menu leaves out its sign-in links. */
  onLogin: boolean;
}

/**
 * The pill at the far right: account, the pages that aren't in the nav, and the
 * theme. Escape, a click outside, picking a link or tabbing out closes it.
 */
function AccountMenu({ user, loginHref, pathname, onLogin }: AccountMenuProps) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        button.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const close = () => setOpen(false);
  const divider = <span className="my-2 block h-px bg-border" aria-hidden />;
  const pages = [
    ...(user ? [{ to: "/home", label: "Home" }] : []),
    { to: "/map", label: "Map" },
    { to: "/trip", label: "My trip" },
    { to: "/post", label: "Post a listing" },
  ];

  return (
    <div
      ref={box}
      className="relative shrink-0"
      // Tabbing out closes it. (A click inside can blur to nothing first, so only close when focus lands somewhere else.)
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) close();
      }}
    >
      <button
        ref={button}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-controls={panelId}
        aria-label={user ? `Menu, signed in as ${user.name}` : "Sign in, create an account or open the menu"}
        className={cn(
          "flex h-11 items-center gap-3 rounded-full border border-border bg-card pl-1.5 pr-3.5 transition-shadow hover:shadow-md",
          open && "shadow-md",
        )}
      >
        {user ? (
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-gold text-xs font-bold text-gold-foreground">{initials(user.name)}</span>
        ) : (
          <>
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-secondary text-muted-foreground">
              <UserIcon className="h-4 w-4" aria-hidden="true" />
            </span>
            <span className="hidden text-sm font-medium text-foreground sm:inline">Sign in</span>
          </>
        )}
        <Menu className="h-4 w-4 text-foreground" aria-hidden="true" />
      </button>

      {open && (
        <div
          id={panelId}
          // Scrolls inside itself on a short screen: the header is sticky, so the page can't scroll to the rest.
          className="absolute right-0 top-full z-50 mt-2 max-h-[calc(100dvh-9rem)] w-60 overflow-hidden overflow-y-auto rounded-2xl border border-border bg-popover py-2 text-popover-foreground shadow-xl lg:max-h-[calc(100dvh-5rem)] origin-top-right animate-in duration-150 fade-in-0 zoom-in-95 motion-reduce:animate-none"
        >
          {user ? (
            <>
              <Link to="/account" onClick={close} className={cn(menuItem, "font-semibold")}>My account</Link>
              {divider}
            </>
          ) : (
            !onLogin && (
              <>
                <Link to={loginHref} onClick={close} className={cn(menuItem, "font-semibold")}>Sign in</Link>
                <Link to={`${loginHref}&mode=signup`} onClick={close} className={menuItem}>Create an account</Link>
                {divider}
              </>
            )
          )}
          {pages.map(({ to, label }) => {
            const active = pathname.startsWith(to);
            return (
              <Link key={to} to={to} onClick={close} aria-current={active ? "page" : undefined} className={cn(menuItem, active && "bg-accent font-medium")}>
                {label}
              </Link>
            );
          })}
          {divider}
          <ThemeChoices stacked className="px-2" />
        </div>
      )}
    </div>
  );
}

/** The same header on every page; child pages put their Back row under it (see Layout). */
export function SiteHeader() {
  const user = useUser();
  const { pathname, search } = useLocation();
  const { glass, collapsed } = useHeaderScroll(pathname);
  const type = new URLSearchParams(search).get("type");
  const onLogin = pathname === "/login";
  const loginHref = `/login?next=${encodeURIComponent(pathname + search)}`;

  // Already on a page with its own search box (search results, Explore): go
  // back up to it, so the search in the address stays. Anywhere else the pill
  // opens the search page.
  const onPill = (e: MouseEvent<HTMLAnchorElement>) => {
    if ((pathname !== "/search" && pathname !== "/explore") || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    window.scrollTo(0, 0);
    const box = pathname === "/search" ? document.querySelector<HTMLInputElement>("[data-site-search]") : document.getElementById("explore-q");
    box?.focus({ preventScroll: true });
  };

  const links = [
    { to: "/explore?type=event", label: "Events", active: pathname === "/explore" && type === "event" },
    { to: "/explore?type=place", label: "Places", active: pathname === "/explore" && type === "place" },
    { to: "/explore?type=item", label: "Shop", active: pathname === "/explore" && type === "item" },
  ];

  return (
    // Transparent at the top of the page; a blurred sheet once anything scrolls under it.
    <header
      className={cn(
        "sticky top-0 z-40 h-16 border-b text-foreground transition-[background-color,border-color,backdrop-filter] duration-200",
        glass
          ? "border-border bg-background/80 backdrop-blur-xl supports-[backdrop-filter]:bg-background/65"
          : "border-transparent bg-transparent",
      )}
    >
      <div className="container flex h-full items-center gap-2">
        <Link to={user ? "/home" : "/"} className="-ml-1 shrink-0 rounded-lg px-1 py-1" aria-label="Epiphany home">
          {/* On a phone the name gives way to the mark while the search pill is showing. */}
          <Wordmark className={cn(collapsed && "max-sm:hidden")} />
          <LogoMark className={cn("hidden h-9 w-9", collapsed && "max-sm:block")} />
        </Link>

        {/* The nav links and the search pill share one slot between the logo and
            the controls on the right, so the pill takes the links' place and can
            never overlap them. */}
        <div className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)] items-center">
          <nav
            aria-label="Main"
            {...(collapsed ? { inert: "" } : {})}
            className={cn(
              "col-start-1 row-start-1 ml-4 hidden items-center gap-0.5 transition-opacity duration-200 motion-reduce:transition-none lg:flex xl:ml-6 xl:gap-1",
              collapsed && "pointer-events-none opacity-0",
            )}
          >
            {links.map((l) => (
              <Link key={l.label} to={l.to} className={navLink(l.active)} aria-current={l.active ? "page" : undefined}>
                {l.label}
              </Link>
            ))}
          </nav>

          <div className="pointer-events-none col-start-1 row-start-1 flex flex-1 justify-center px-1 sm:px-2">
            <Link
              to="/search"
              state={{ focusSearch: true }}
              onClick={onPill}
              aria-label="Search events, places and things to buy"
              aria-hidden={collapsed ? undefined : true}
              tabIndex={collapsed ? undefined : -1}
              className={cn(
                "flex h-11 min-w-0 max-w-full items-center gap-1 overflow-hidden rounded-full border border-border bg-card pl-4 pr-1.5 text-sm max-lg:w-full max-lg:max-w-sm max-lg:justify-between text-foreground shadow-sm transition-[opacity,transform] duration-200 [transition-timing-function:cubic-bezier(0.2,0,0,1)] hover:border-primary motion-reduce:transition-none lg:gap-3 lg:pl-5",
                collapsed ? "pointer-events-auto translate-y-0 scale-100 opacity-100" : "pointer-events-none translate-y-2 scale-95 opacity-0",
              )}
            >
              <span className="truncate font-semibold">Search</span>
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

        <div className="ml-auto flex items-center gap-1 lg:ml-0 lg:gap-2">
          <Link
            to="/post"
            aria-current={pathname.startsWith("/post") ? "page" : undefined}
            className={cn(
              "hidden rounded-full px-4 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground lg:inline-flex",
              pathname.startsWith("/post") && "bg-accent text-foreground",
            )}
          >
            Post a listing
          </Link>
          <AccountMenu user={user} loginHref={loginHref} pathname={pathname} onLogin={onLogin} />
        </div>
      </div>
    </header>
  );
}
