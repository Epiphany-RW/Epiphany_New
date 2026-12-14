import { Link, useLocation } from "react-router-dom";
import { Compass, Home, Luggage, Map, PlusCircle, User } from "lucide-react";
import { useUser } from "@/hooks/use-store";
import { cn } from "@/lib/utils";

/** Mobile only. Same look as the original app: card background, icon over label. */
export function BottomNav() {
  const user = useUser();
  const { pathname } = useLocation();
  const items = [
    { icon: Home, label: "Home", to: user ? "/home" : "/", active: pathname === "/" || pathname === "/home" },
    { icon: Compass, label: "Explore", to: "/explore", active: pathname === "/explore" },
    { icon: PlusCircle, label: "Post", to: "/post", active: pathname.startsWith("/post") },
    { icon: Map, label: "Map", to: "/map", active: pathname === "/map" },
    { icon: Luggage, label: "Trip", to: "/trip", active: pathname.startsWith("/trip") },
    {
      icon: User,
      label: user ? "Account" : "Sign in",
      to: user ? "/account" : "/login",
      active: pathname.startsWith("/account") || pathname === "/login" || pathname === "/admin",
    },
  ];
  return (
    <nav aria-label="App" className="pb-safe fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card/95 backdrop-blur md:hidden">
      <ul className="mx-auto grid h-16 max-w-md grid-cols-6">
        {items.map(({ icon: Icon, label, to, active }) => (
          <li key={label}>
            <Link
              to={to}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex h-full flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors",
                active ? "text-gold" : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Icon className="h-5 w-5" aria-hidden="true" strokeWidth={active ? 2.4 : 2} />
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
