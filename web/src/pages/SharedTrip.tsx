import { useParams, Link } from "react-router-dom";
import { Clock, Lightbulb, Luggage, MapPin } from "lucide-react";
import { Layout, PageHeader } from "@/components/Layout";
import { EmptyState } from "@/components/EmptyState";
import { LoadError } from "@/components/LoadError";
import { ListingImage } from "@/components/ListingImage";
import { Button } from "@/components/ui/button";
import { useStoreQuery } from "@/hooks/use-store";
import { TYPES } from "@/lib/constants";
import { getSharedTrip } from "@/lib/store";
import { daysBetween, fmtTripDay, fmtTripLongDay, KIGALI_TIME_NOTE } from "@/lib/trip";
import type { SharedTrip } from "@/lib/types";

type SharedItem = SharedTrip["items"][number];

/** Someone's trip plan, read-only, from a link they shared. Only live listings show; no booking details. */
export default function SharedTripPage() {
  const { token = "" } = useParams();
  const q = useStoreQuery(() => (/^[0-9a-f-]{36}$/i.test(token) ? getSharedTrip(token) : Promise.resolve(null)), [token]);
  const t = q.data;

  if (q.loading) {
    return (
      <Layout title="Shared trip" back="/">
        <div className="container space-y-4 py-10" aria-busy="true" aria-label="Loading the trip">
          <div className="h-10 w-2/3 animate-pulse rounded-lg bg-card" />
          <div className="h-48 animate-pulse rounded-2xl bg-card" />
        </div>
      </Layout>
    );
  }
  if (q.error) {
    return (
      <Layout title="Shared trip" back="/">
        <div className="container py-10"><LoadError message={q.error} onRetry={q.reload} /></div>
      </Layout>
    );
  }
  if (!t) {
    return (
      <Layout title="Trip not found" back="/">
        <div className="container py-10">
          <EmptyState icon={Luggage} title="This trip isn't shared any more" action={<Button asChild variant="gold"><Link to="/trip">Plan your own trip</Link></Button>}>
            The link may be mistyped, or the person who shared it stopped sharing.
          </EmptyState>
        </div>
      </Layout>
    );
  }

  const range = daysBetween(t.startDate, t.endDate);
  const days = [...new Set([...range, ...t.items.map((i) => i.day).filter((d): d is string => !!d)])].sort();
  const sortDay = (a: SharedItem, b: SharedItem) =>
    a.startTime && b.startTime ? a.startTime.localeCompare(b.startTime) : a.startTime ? -1 : b.startTime ? 1 : a.position - b.position;
  const ideas = t.items.filter((i) => !i.day);

  return (
    <Layout title={t.title} back="/">
      <PageHeader
        title={t.title}
        subtitle={<>{t.startDate && t.endDate ? `${fmtTripDay(t.startDate)} to ${fmtTripDay(t.endDate)}. ` : ""}A shared plan, read-only. {KIGALI_TIME_NOTE}</>}
      />
      <div className="container space-y-4 py-6 md:py-10">
        {days.length === 0 && ideas.length === 0 && (
          <EmptyState icon={Luggage} title="Nothing on this plan yet">Check back later.</EmptyState>
        )}
        {days.map((d) => {
          const list = t.items.filter((i) => i.day === d).sort(sortDay);
          return (
            <section key={d} aria-labelledby={`h-${d}`} className="rounded-2xl border border-border bg-card p-4 sm:p-5">
              <h2 id={`h-${d}`} className="text-lg font-bold">{fmtTripLongDay(d)}</h2>
              {list.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">Free day.</p> : <ol className="mt-3 space-y-3">{list.map((i) => <SharedStop key={i.id} item={i} />)}</ol>}
            </section>
          );
        })}
        {ideas.length > 0 && (
          <section aria-labelledby="ideas" className="rounded-2xl border border-border bg-card p-4 sm:p-5">
            <h2 id="ideas" className="flex items-center gap-2 text-lg font-bold"><Lightbulb className="h-5 w-5 text-gold" aria-hidden="true" />Ideas</h2>
            <ul className="mt-3 space-y-3">{ideas.map((i) => <SharedStop key={i.id} item={i} />)}</ul>
          </section>
        )}
        <p className="text-sm text-muted-foreground">
          Want your own? <Link to="/trip" className="font-medium text-gold hover:underline">Plan a trip on Epiphany</Link>.
        </p>
      </div>
    </Layout>
  );
}

function SharedStop({ item: i }: { item: SharedItem }) {
  const l = i.listing;
  return (
    <li className="flex gap-3 rounded-xl border border-border bg-background/40 p-3">
      <Link to={`/listing/${encodeURIComponent(l.id)}`} className="block h-16 w-16 shrink-0 overflow-hidden rounded-lg" tabIndex={-1} aria-hidden="true">
        <ListingImage listing={l} sizes="64px" className="h-full w-full" alt="" />
      </Link>
      <div className="min-w-0">
        <Link to={`/listing/${encodeURIComponent(l.id)}`} className="font-semibold leading-snug hover:underline">{l.title}</Link>
        <ul className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-sm text-muted-foreground">
          <li>{TYPES[l.type].label}</li>
          {i.startTime && <li className="flex items-center gap-1"><Clock className="h-3.5 w-3.5" aria-hidden="true" />{i.startTime}</li>}
          {l.location?.name && <li className="flex min-w-0 items-center gap-1"><MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /><span className="truncate">{l.location.name}</span></li>}
          {l.type === "place" && l.hours && <li>Open {l.hours}</li>}
        </ul>
        {i.note && <p className="mt-1 text-sm">{i.note}</p>}
      </div>
    </li>
  );
}
