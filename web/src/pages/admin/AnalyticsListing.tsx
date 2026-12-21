import { Link, useParams } from "react-router-dom";
import { ExternalLink, Users as UsersIcon } from "lucide-react";
import { EmptyState } from "@/components/EmptyState";
import { LoadError } from "@/components/LoadError";
import { Button } from "@/components/ui/button";
import { useStoreQuery } from "@/hooks/use-store";
import { TYPES } from "@/lib/constants";
import { fmtDateTime } from "@/lib/format";
import { publicListingUrl } from "@/lib/site";
import { adminListingBreakdown, adminListingDaily, adminListingPeople, adminListingStats } from "@/lib/store";
import { daysBetween, fmtTripDay } from "@/lib/trip";
import type { ListingBreakdown, ListingDay, ListingEventKind, ListingPerson, ListingStats } from "@/lib/types";
import { AdminPage, StatTile } from "./AdminShell";
import { fmtN, fmtPct, RangePicker, useRange } from "./analytics-range";
import { Breakdown, DEVICE_LABEL, KIND_LABEL, REF_LABEL, TrendChart } from "./analytics-charts";

export default function AnalyticsListing() {
  const { id = "" } = useParams();
  const r = useRange();
  const q = useStoreQuery(
    () => Promise.all([adminListingStats(r.fromIso, r.toIso), adminListingDaily(id, r.fromIso, r.toIso), adminListingBreakdown(id, r.fromIso, r.toIso), adminListingPeople(id, r.fromIso, r.toIso)]),
    [id, r.fromIso, r.toIso],
  );
  const back = `/admin/analytics${r.days === 30 ? "" : `?days=${r.days}`}`;
  const stats = q.data?.[0].find((s) => s.id === id) ?? null;
  const title = stats?.title ?? "Listing analytics";

  return (
    <AdminPage
      title={title}
      subtitle={`${stats ? `${TYPES[stats.type].label}. ` : ""}${fmtTripDay(r.firstDay)} to ${fmtTripDay(r.today)}, Kigali days.`}
      back={back}
      actions={
        <>
          <RangePicker days={r.days} setDays={r.setDays} />
          <Button asChild variant="outline" size="sm" className="min-h-10">
            <a href={publicListingUrl(id)} target="_blank" rel="noopener noreferrer"><ExternalLink aria-hidden="true" />Open on the live site</a>
          </Button>
        </>
      }
    >
      {q.loading ? (
        <div className="space-y-4" aria-busy="true" aria-label="Loading">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <div key={i} className="h-24 animate-pulse rounded-xl bg-card" />)}</div>
          <div className="h-72 animate-pulse rounded-xl bg-card" />
        </div>
      ) : q.error ? (
        <LoadError message={q.error} onRetry={q.reload} />
      ) : !stats ? (
        <EmptyState title="No numbers for this listing">It isn't live, or it was deleted. Only live listings are counted.</EmptyState>
      ) : (
        <Detail stats={stats} daily={q.data![1]} breakdown={q.data![2]} people={q.data![3]} range={daysBetween(r.firstDay, r.today)} />
      )}
    </AdminPage>
  );
}

function Detail({ stats: s, daily, breakdown, people, range }: { stats: ListingStats; daily: ListingDay[]; breakdown: ListingBreakdown; people: ListingPerson[]; range: string[] }) {
  const clicks = s.bookClicks + s.officialLink + s.directions + s.shares + s.saves + s.contact;
  // Every day in the range, zero where nothing happened.
  const byDay = new Map(daily.map((d) => [d.day, d]));
  const days = range.map((d) => byDay.get(d) ?? { day: d, views: 0, clicks: 0 });

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Views" value={fmtN(s.views)} />
        <StatTile label="People who did anything" value={fmtN(s.uniqueVisitors)} sub={`Viewed or tapped. ${fmtN(s.signedInVisitors)} signed in`} />
        <StatTile label="Clicks" value={fmtN(clicks)} />
        <StatTile label="Bookings" value={fmtN(s.bookings)} sub={`Conversion ${fmtPct(s.conversion)}`} />
      </div>

      <TrendChart days={days} metrics={[{ key: "views", label: "Views", word: "views" }, { key: "clicks", label: "Clicks", word: "clicks" }]} />

      <div className="grid gap-6 lg:grid-cols-3">
        <Breakdown title="Clicks by kind" rows={(["book_click", "official_link", "directions", "share", "save", "contact"] as const).map((k) => ({
          key: k, label: KIND_LABEL[k], count: { book_click: s.bookClicks, official_link: s.officialLink, directions: s.directions, share: s.shares, save: s.saves, contact: s.contact }[k],
        }))} />
        <Breakdown title="Where visitors came from" rows={breakdown.referrers.map((x) => ({ key: x.key, label: REF_LABEL[x.key] ?? x.key, count: x.count }))} empty="No views in this range." />
        <Breakdown title="Devices" rows={breakdown.devices.map((x) => ({ key: x.key, label: DEVICE_LABEL[x.key] ?? x.key, count: x.count }))} empty="No views in this range." />
      </div>

      <People people={people} anonymous={breakdown.anonymousVisitors} />
    </div>
  );
}

function People({ people, anonymous }: { people: ListingPerson[]; anonymous: number }) {
  return (
    <section aria-labelledby="people-h" className="rounded-xl border border-border bg-card p-4 md:p-5">
      <h2 id="people-h" className="flex items-center gap-2 font-semibold"><UsersIcon className="h-4 w-4 text-gold" aria-hidden="true" />Who viewed or clicked</h2>
      <p className="mt-1 text-sm text-muted-foreground">Signed-in people only, most recent first.{people.length >= 500 && " Only the latest 500 are listed."}</p>
      {people.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">No signed-in visitors in this range.</p>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm">
            <thead className="text-left text-muted-foreground">
              <tr>
                <th scope="col" className="py-2 font-medium">Person</th>
                <th scope="col" className="py-2 font-medium">What they did</th>
                <th scope="col" className="py-2 text-right font-medium">Last seen</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {people.map((p) => (
                <tr key={p.userId}>
                  <th scope="row" className="py-2 pr-3 text-left font-normal">
                    <Link to={`/admin/users/${encodeURIComponent(p.userId)}`} className="font-medium hover:underline">{p.name || "No name"}</Link>
                    <span className="block text-xs text-muted-foreground">{p.email}</span>
                  </th>
                  <td className="py-2 pr-3 text-muted-foreground">
                    {(Object.keys(KIND_LABEL) as ListingEventKind[]).filter((k) => p.counts[k]).map((k) => `${KIND_LABEL[k]} ${p.counts[k]}`).join(", ")}
                  </td>
                  <td className="whitespace-nowrap py-2 text-right tabular-nums text-muted-foreground">{fmtDateTime(p.lastSeen)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-3 border-t border-border pt-3 text-sm">
        Anonymous visitors: <span className="font-semibold tabular-nums">{fmtN(anonymous)}</span>
        <span className="text-muted-foreground"> (not signed in; counted by browser, never named)</span>
      </p>
    </section>
  );
}
