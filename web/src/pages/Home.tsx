import { Link } from "react-router-dom";
import { CalendarCheck, ChevronRight, Map, MapPin, PlusCircle, ShoppingBag, Store, Ticket } from "lucide-react";
import { DiscoverRows } from "@/components/DiscoverRows";
import { Layout, PageHeader } from "@/components/Layout";
import { SavedList } from "@/components/SavedList";
import { SearchBar } from "@/components/SearchBar";
import { Button } from "@/components/ui/button";
import { useStoreQuery, useUser } from "@/hooks/use-store";
import { TYPES } from "@/lib/constants";
import { firstName } from "@/lib/format";
import { listMyBookings, listMyListings, listSaved } from "@/lib/store";
import { cn } from "@/lib/utils";

/** Two items: two columns, no hole. Three: three columns from lg (two on tablets). */
const gridCols = (n: number) => (n >= 3 ? "md:grid-cols-2 lg:grid-cols-3" : n === 2 ? "md:grid-cols-2" : "");

const SHORTCUTS = [
  { to: "/explore?type=event", title: "Events", text: "Concerts, sports, classes and festivals", icon: Ticket, tone: "bg-gold/15 text-gold" },
  { to: "/explore?type=place", title: "Places", text: "Parks, memorials, galleries and markets", icon: MapPin, tone: "bg-sky-400/15 text-sky-700 dark:text-sky-300" },
  { to: "/explore?type=item", title: "Shop", text: "Crafts, fashion and coffee from local makers", icon: ShoppingBag, tone: "bg-emerald-400/15 text-emerald-700 dark:text-emerald-300" },
  { to: "/map", title: "Map", text: "See everything near you", icon: Map, tone: "bg-violet-400/15 text-violet-700 dark:text-violet-300" },
];

export default function Home() {
  const user = useUser()!;
  const bookings = useStoreQuery(() => listMyBookings(user.id), [user.id]);
  const saved = useStoreQuery(() => listSaved(user.id), [user.id]);
  const mine = useStoreQuery(() => (user.operator ? listMyListings(user.id) : Promise.resolve([])), [user.id, !!user.operator]);
  const live = mine.data?.filter((l) => l.status === "live").length ?? 0;
  const fixes = mine.data?.filter((l) => l.status === "rejected").length ?? 0;

  return (
    <Layout title="Home">
      <PageHeader title={`Hi ${firstName(user.name)}`} subtitle="What would you like to do today?">
        <SearchBar className="max-w-2xl" />
      </PageHeader>

      <div className="container space-y-12 py-8 md:py-12">
        <nav aria-label="Browse" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {SHORTCUTS.map(({ to, title, text, icon: Icon, tone }) => (
            <Link key={title} to={to} className="group flex items-start gap-3 rounded-xl border border-border bg-card p-4 transition-colors hover:border-primary/60 md:p-5">
              <span className={cn("flex h-11 w-11 shrink-0 items-center justify-center rounded-xl", tone)}>
                <Icon className="h-5 w-5" aria-hidden="true" />
              </span>
              <span className="min-w-0">
                <span className="block font-semibold">{title}</span>
                <span className="mt-0.5 hidden text-sm text-muted-foreground sm:block">{text}</span>
              </span>
            </Link>
          ))}
        </nav>

        {/* The carousel comes straight after the shortcuts; bookings, saved places and the business card sit under it. */}
        <DiscoverRows
          variant="home"
          afterHero={
            <>
            {bookings.data && bookings.data.length > 0 && (
              <section aria-labelledby="my-bookings">
                <div className="mb-4 flex items-end justify-between">
                  <h2 id="my-bookings" className="text-xl font-bold tracking-tight md:text-2xl">Your bookings</h2>
                  <Link to="/account" className="inline-flex min-h-11 items-center text-sm font-medium text-gold hover:underline">See all bookings</Link>
                </div>
                <ul className={cn("grid grid-cols-[minmax(0,1fr)] gap-3", gridCols(Math.min(3, bookings.data.length)))}>
                  {bookings.data.slice(0, 3).map((b) => (
                    <li key={b.id}>
                      <Link to={`/listing/${encodeURIComponent(b.listingId)}`} className="flex items-center gap-3 rounded-xl border border-border bg-card p-4 hover:border-primary/60">
                        <CalendarCheck className="h-5 w-5 shrink-0 text-gold" aria-hidden="true" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium">{b.title}</span>
                          <span className="text-sm text-muted-foreground">
                            Code <span className="font-mono font-semibold text-foreground">{b.code}</span>
                          </span>
                        </span>
                        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {saved.data && saved.data.length > 0 && (
              <section aria-labelledby="my-saved">
                <div className="mb-4 flex items-end justify-between">
                  <h2 id="my-saved" className="text-xl font-bold tracking-tight md:text-2xl">Saved for later</h2>
                  {saved.data.length > 3 && <Link to="/account#saved" className="inline-flex min-h-11 items-center text-sm font-medium text-gold hover:underline">See all {saved.data.length}</Link>}
                </div>
                <SavedList items={saved.data.slice(0, 3)} userId={user.id} className={gridCols(Math.min(3, saved.data.length))} />
              </section>
            )}

            {/* Operators see their business first; everyone else browses first and sees the invite to post last. */}
            {user.operator ? (
              <section aria-labelledby="my-business" className="flex flex-col gap-4 rounded-xl border border-border bg-card p-5 sm:flex-row sm:items-center">
                <Store className="h-6 w-6 shrink-0 text-gold" aria-hidden="true" />
                <div className="flex-1">
                  <h2 id="my-business" className="font-semibold">{user.operator.business}</h2>
                  <p className="text-sm text-muted-foreground">
                    {mine.data?.length
                      ? `${live} live${fixes ? `, ${fixes} need${fixes === 1 ? "s" : ""} fixes` : ""}. Manage them from your account.`
                      : `You can post ${user.operator.kinds.map((k) => TYPES[k].plural.toLowerCase()).join(", ")}.`}
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button asChild variant="outline"><Link to="/account">My listings</Link></Button>
                  <Button asChild variant="gold"><Link to="/post"><PlusCircle aria-hidden="true" />Post a listing</Link></Button>
                </div>
              </section>
            ) : null}
            </>
          }
        />

        {!user.operator && (
          <section aria-labelledby="become-op" className="flex flex-col gap-4 rounded-xl border border-dashed border-border p-5 sm:flex-row sm:items-center">
            <Store className="h-6 w-6 shrink-0 text-gold" aria-hidden="true" />
            <div className="flex-1">
              <h2 id="become-op" className="font-semibold">Run events, a place or a shop?</h2>
              <p className="text-sm text-muted-foreground">Become an operator to post on Epiphany. It's free and takes a couple of minutes.</p>
            </div>
            <Button asChild variant="gold"><Link to="/account/operator">Become an operator</Link></Button>
          </section>
        )}
      </div>
    </Layout>
  );
}
