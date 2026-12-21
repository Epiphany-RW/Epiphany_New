import { useEffect, type ReactNode } from "react";
import { BackButton } from "@/components/BackButton";
import { BottomNav } from "@/components/BottomNav";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { useScrollMemory } from "@/hooks/use-scroll-memory";
import { useUser } from "@/hooks/use-store";
import { cn } from "@/lib/utils";

interface LayoutProps {
  children: ReactNode;
  /** Page title for the browser tab. */
  title?: string;
  /**
   * Child pages (a listing, account settings, the post form): a Back row under
   * the header, so the header itself is identical on every page. A string is
   * the parent page to go to when there is no earlier page in the app (opened
   * from a shared link); { direct } always goes there.
   */
  back?: boolean | string | { to: string; direct: true };
  /** Hide the mobile bottom nav on pages with their own fixed action bar. */
  hideBottomNav?: boolean;
  /** Extra bottom padding class for pages with their own fixed bar on mobile. */
  bottomPad?: string;
  /** true: always; "desktop": hidden on phones (e.g. inside a multi-step form); false: never. */
  footer?: boolean | "desktop";
  /** The page ends in a coloured band, so the footer starts right under it. */
  flushFooter?: boolean;
}

export function Layout({ children, title, back, hideBottomNav, bottomPad, footer = true, flushFooter }: LayoutProps) {
  const user = useUser();
  useEffect(() => {
    document.title = title ? `${title} | Epiphany` : "Epiphany: events, places and local shopping in Rwanda";
  }, [title]);
  useScrollMemory();

  return (
    <div className={cn("flex min-h-screen flex-col", hideBottomNav ? bottomPad : "pb-nav")}>
      <a
        href="#main"
        className="sr-only z-50 rounded-lg bg-gold px-4 py-2 font-semibold text-gold-foreground focus:not-sr-only focus:fixed focus:left-3 focus:top-3"
      >
        Skip to content
      </a>
      <SiteHeader />
      {back && (
        <nav aria-label="Back" className="border-b border-border bg-background">
          <div className="container flex h-12 items-center">
            <BackButton
              fallback={typeof back === "string" ? back : typeof back === "object" ? back.to : user ? "/home" : "/"}
              direct={typeof back === "object"}
              className="-ml-3 min-h-11 px-3 text-sm text-foreground/90 hover:bg-secondary hover:text-foreground"
            />
          </div>
        </nav>
      )}
      <main id="main" tabIndex={-1} className="flex-1 outline-none">
        {children}
      </main>
      {footer === "desktop" ? (
        <div className="hidden md:block">
          <SiteFooter />
        </div>
      ) : (
        footer && <SiteFooter flush={flushFooter} />
      )}
      {!hideBottomNav && <BottomNav />}
    </div>
  );
}

/** The blue band under the header, as in the original AppHeader: title, subtitle and optional tools. */
export function PageHeader({ title, subtitle, children, className }: { title: ReactNode; subtitle?: ReactNode; children?: ReactNode; className?: string }) {
  return (
    <section className={cn("dark brand-band relative bg-primary text-primary-foreground", className)}>
      <div className="rw-pattern pointer-events-none absolute inset-0" aria-hidden="true" />
      <div className="container relative pb-6 pt-4 md:pb-8 md:pt-8">
        <h1 className="text-2xl font-bold tracking-tight md:text-4xl">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-white/85 md:mt-2 md:text-base">{subtitle}</p>}
        {children && <div className="mt-4 md:mt-6">{children}</div>}
      </div>
    </section>
  );
}
