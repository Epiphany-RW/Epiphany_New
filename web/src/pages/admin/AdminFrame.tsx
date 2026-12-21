import { useEffect, useState, type ReactNode } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import {
  BarChart3, BookOpen, Bot, CalendarCheck, ExternalLink, ImageOff, LayoutDashboard, LayoutTemplate, ListChecks, LogOut, Menu, Store, Upload, Users as UsersIcon,
} from "lucide-react";
import { BackButton } from "@/components/BackButton";
import { ThemeChoices } from "@/components/ThemeToggle";
import { LiveStatus } from "@/components/LiveStatus";
import { LogoMark } from "@/components/Logo";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { useScrollMemory } from "@/hooks/use-scroll-memory";
import { signingOut, useUser } from "@/hooks/use-store";
import { initials } from "@/lib/format";
import { useAutoRefresh } from "@/lib/live";
import { PUBLIC_SITE_URL } from "@/lib/site";
import { signOut } from "@/lib/store";
import { cn } from "@/lib/utils";

export const ADMIN_SECTIONS = [
  { to: "/admin", label: "Overview", icon: LayoutDashboard, end: true },
  { to: "/admin/listings", label: "Listings", icon: BookOpen },
  { to: "/admin/review", label: "Review", icon: ListChecks },
  { to: "/admin/needs-photo", label: "Needs a photo", icon: ImageOff },
  { to: "/admin/homepage", label: "Homepage", icon: LayoutTemplate },
  { to: "/admin/analytics", label: "Analytics", icon: BarChart3 },
  { to: "/admin/users", label: "Users", icon: UsersIcon },
  { to: "/admin/operators", label: "Operators", icon: Store },
  { to: "/admin/bookings", label: "Bookings", icon: CalendarCheck },
  { to: "/admin/scraper", label: "Scraper", icon: Bot },
  { to: "/admin/import", label: "Import", icon: Upload },
];

function SectionLinks({ onPick }: { onPick?: () => void }) {
  return (
    <ul className="space-y-0.5">
      {ADMIN_SECTIONS.map((s) => (
        <li key={s.to}>
          <NavLink
            to={s.to}
            end={s.end}
            onClick={onPick}
            className={({ isActive }) =>
              cn(
                "flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm font-medium lg:min-h-10 transition-colors",
                isActive ? "bg-secondary text-foreground" : "text-muted-foreground hover:bg-secondary/60 hover:text-foreground",
              )
            }
          >
            <s.icon className="h-4 w-4 shrink-0" aria-hidden="true" />
            {s.label}
          </NavLink>
        </li>
      ))}
    </ul>
  );
}

/**
 * Back to the parent admin page (or back in history inside the admin site).
 * `to` is always an /admin path, so it never leaves the admin site.
 */
export function AdminBack({ to, className }: { to: string; className?: string }) {
  return (
    <BackButton
      fallback={to.startsWith("/admin") ? to : "/admin"}
      className={cn("-ml-2 min-h-11 px-2 lg:min-h-10 text-sm text-muted-foreground hover:bg-secondary/60 hover:text-foreground", className)}
    />
  );
}

/**
 * The admin site's own frame: a sidebar with the admin sections, the signed-in
 * admin and Sign out. No public header, footer or bottom bar, and no links
 * into the public pages (the live site opens in a new tab).
 *
 * back: for pages that bring their own heading (the listing editor), a back
 * control above it, to this /admin path when there's no history. Pages using
 * AdminPage pass `back` there instead, which puts it in AdminHeading.
 */
export function AdminFrame({ title, children, bottomPad, back }: { title?: string; children: ReactNode; bottomPad?: string; back?: boolean | string; hideBottomNav?: boolean; footer?: boolean | "desktop" }) {
  const user = useUser();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [menu, setMenu] = useState(false);
  // Sign-ups, bookings and scraper runs happen elsewhere: keep every admin page current.
  useAutoRefresh(30e3);

  useEffect(() => {
    document.title = title ? `${title} | Epiphany admin` : "Epiphany admin";
  }, [title]);
  useEffect(() => {
    setMenu(false);
  }, [pathname]);
  useScrollMemory();

  const onSignOut = async () => {
    signingOut.current = true;
    await signOut();
    navigate("/login", { replace: true });
    window.setTimeout(() => (signingOut.current = false), 0);
  };

  const brand = (
    <Link to="/admin" className="flex items-center gap-2 rounded-lg px-1 py-1 font-bold tracking-tight">
      <LogoMark className="h-8 w-8 shrink-0" />
      <span>Epiphany</span>
      <span className="rounded-md bg-gold/15 px-1.5 py-0.5 text-xs font-semibold text-gold">Admin</span>
    </Link>
  );

  const footer = (
    <div className="space-y-1 border-t border-border pt-3">
      <ThemeChoices className="px-1 pb-1" />
      <a
        href={PUBLIC_SITE_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm text-muted-foreground hover:bg-secondary/60 hover:text-foreground"
      >
        <ExternalLink className="h-4 w-4" aria-hidden="true" />
        Open the live site
      </a>
      {user && (
        <div className="flex items-center gap-3 rounded-lg px-3 py-2">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gold text-xs font-bold text-gold-foreground">{initials(user.name)}</span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium">{user.name}</span>
            <span className="block truncate text-xs text-muted-foreground">{user.email}</span>
          </span>
        </div>
      )}
      <button
        type="button"
        onClick={onSignOut}
        className="flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-sm text-muted-foreground hover:bg-secondary/60 hover:text-foreground"
      >
        <LogOut className="h-4 w-4" aria-hidden="true" />
        Sign out
      </button>
    </div>
  );

  return (
    <div className={cn("min-h-screen bg-background lg:pl-64", bottomPad)}>
      <a href="#main" className="sr-only z-[60] rounded-lg bg-gold px-4 py-2 font-semibold text-gold-foreground focus:not-sr-only focus:fixed focus:left-3 focus:top-3">
        Skip to content
      </a>
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 flex-col border-r border-border bg-card px-3 py-4 lg:flex" aria-label="Admin">
        <div className="mb-4 px-2">{brand}</div>
        <nav aria-label="Admin sections" className="flex-1 overflow-y-auto">
          <SectionLinks />
        </nav>
        {footer}
      </aside>

      {/* Phone / tablet top bar */}
      <header className="sticky top-0 z-40 flex h-14 items-center gap-2 border-b border-border bg-card px-3 lg:hidden">
        <button
          type="button"
          onClick={() => setMenu(true)}
          className="inline-flex h-11 w-11 items-center justify-center rounded-lg hover:bg-secondary/60"
          aria-label="Open admin menu"
          aria-expanded={menu}
        >
          <Menu className="h-5 w-5" />
        </button>
        {brand}
      </header>
      {/* Phone menu: a real dialog (Escape closes it, focus stays inside). */}
      <Sheet open={menu} onOpenChange={setMenu}>
        <SheetContent side="left" className="flex w-72 max-w-[85vw] flex-col border-border bg-card px-3 py-4 lg:hidden [&>button]:right-3 [&>button]:top-5 [&>button]:flex [&>button]:h-11 [&>button]:w-11 [&>button]:items-center [&>button]:justify-center">
          <SheetTitle className="sr-only">Admin menu</SheetTitle>
          <SheetDescription className="sr-only">The admin sections and your account.</SheetDescription>
          <div className="mb-4 flex items-center px-2 pr-12">{brand}</div>
          <nav aria-label="Admin sections" className="flex-1 overflow-y-auto">
            <SectionLinks onPick={() => setMenu(false)} />
          </nav>
          {footer}
        </SheetContent>
      </Sheet>

      <main id="main" tabIndex={-1} className="outline-none">
        {typeof back === "string" && (
          <div className="px-4 pt-3 md:px-8 md:pt-4">
            <AdminBack to={back} />
          </div>
        )}
        {children}
      </main>
    </div>
  );
}

/**
 * Plain page heading for admin pages (no public-site blue band). `back`: on
 * child pages (a user, a filtered list), the /admin page to return to when
 * there's no history; the control shows on every screen size.
 */
export function AdminHeading({ title, subtitle, children, back }: { title: ReactNode; subtitle?: ReactNode; children?: ReactNode; back?: string }) {
  return (
    <div className="border-b border-border px-4 py-5 md:px-8 md:py-6">
      {back && <AdminBack to={back} className="mb-2" />}
      <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div className="min-w-0">
          <h1 className="break-words text-2xl font-bold tracking-tight">{title}</h1>
          {subtitle && <p className="mt-1 text-sm text-muted-foreground [overflow-wrap:anywhere]">{subtitle}</p>}
          <LiveStatus className="-mb-2 mt-1" />
        </div>
        {children && <div className="flex shrink-0 flex-wrap gap-2">{children}</div>}
      </div>
    </div>
  );
}
