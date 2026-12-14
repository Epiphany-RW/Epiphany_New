import { useEffect, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { BottomNav } from "@/components/BottomNav";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { cn } from "@/lib/utils";

interface LayoutProps {
  children: ReactNode;
  /** Page title for the browser tab. */
  title?: string;
  /** Back control in the header; a string is the parent page when there is no history (see SiteHeader). */
  back?: boolean | string | { to: string; direct: true };
  /** Hide the mobile bottom nav on pages with their own fixed action bar. */
  hideBottomNav?: boolean;
  /** Extra bottom padding class for pages with their own fixed bar on mobile. */
  bottomPad?: string;
  /** true: always; "desktop": hidden on phones (e.g. inside a multi-step form); false: never. */
  footer?: boolean | "desktop";
}

export function Layout({ children, title, back, hideBottomNav, bottomPad, footer = true }: LayoutProps) {
  const { pathname } = useLocation();
  useEffect(() => {
    document.title = title ? `${title} | Epiphany` : "Epiphany: events, places and local shopping in Rwanda";
  }, [title]);
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  return (
    <div className={cn("flex min-h-screen flex-col", hideBottomNav ? bottomPad : "pb-nav")}>
      <a
        href="#main"
        className="sr-only z-50 rounded-lg bg-gold px-4 py-2 font-semibold text-gold-foreground focus:not-sr-only focus:fixed focus:left-3 focus:top-3"
      >
        Skip to content
      </a>
      <SiteHeader back={back} />
      <main id="main" tabIndex={-1} className="flex-1 outline-none">
        {children}
      </main>
      {footer === "desktop" ? (
        <div className="hidden md:block">
          <SiteFooter />
        </div>
      ) : (
        footer && <SiteFooter />
      )}
      {!hideBottomNav && <BottomNav />}
    </div>
  );
}

/** The blue band under the header, as in the original AppHeader: title, subtitle and optional tools. */
export function PageHeader({ title, subtitle, children, className }: { title: ReactNode; subtitle?: ReactNode; children?: ReactNode; className?: string }) {
  return (
    <section className={cn("dark relative overflow-hidden bg-primary text-primary-foreground", className)}>
      <div className="rw-pattern pointer-events-none absolute inset-0" aria-hidden="true" />
      <div className="container relative pb-6 pt-4 md:pb-8 md:pt-8">
        <h1 className="text-2xl font-bold tracking-tight md:text-4xl">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-white/85 md:mt-2 md:text-base">{subtitle}</p>}
        {children && <div className="mt-4 md:mt-6">{children}</div>}
      </div>
    </section>
  );
}
