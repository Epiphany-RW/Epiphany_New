import { useId, useMemo, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, Search } from "lucide-react";
import { ListingImage } from "@/components/ListingImage";
import { useStoreQuery } from "@/hooks/use-store";
import { CATEGORY_ICON, TYPES } from "@/lib/constants";
import { fmtDay } from "@/lib/format";
import { searchCategories, searchListings } from "@/lib/search";
import { listListings } from "@/lib/store";
import type { Listing } from "@/lib/types";
import { cn } from "@/lib/utils";

interface Option {
  key: string;
  to: string;
  content: ReactNode;
}

const NONE: Listing[] = [];
const exploreUrl = (q: string) => `/explore${q ? `?q=${encodeURIComponent(q)}` : ""}`;

/** Search with suggestions while typing. Enter opens Explore with the query, or the suggestion picked with the arrow keys. */
export function SearchBar({ className, size = "md" }: { className?: string; size?: "md" | "lg" }) {
  const navigate = useNavigate();
  const listId = useId();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  // Listings load the first time the box is used, not with the page.
  const [used, setUsed] = useState(false);
  const { data } = useStoreQuery<Listing[] | null>(() => (used ? listListings() : Promise.resolve(null)), [used]);
  const text = q.trim();

  const { options, found } = useMemo(() => {
    const all = data ?? NONE;
    if (!text || !data) return { options: [] as Option[], found: 0 };
    const hits = searchListings(all, text);
    const out: Option[] = searchCategories(all, text).slice(0, 2).map((c) => {
      const Icon = CATEGORY_ICON[c.category] ?? TYPES[c.type].icon;
      return {
        key: `c-${c.type}-${c.category}`,
        to: `/explore?type=${c.type}&cat=${encodeURIComponent(c.category)}`,
        content: (
          <>
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-gold/15 text-gold"><Icon className="h-5 w-5" aria-hidden="true" /></span>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{c.category}</span>
              <span className="block truncate text-sm text-muted-foreground">{c.count} in {TYPES[c.type].plural}</span>
            </span>
          </>
        ),
      };
    });
    for (const l of hits.slice(0, 5)) {
      out.push({
        key: l.id,
        to: `/listing/${encodeURIComponent(l.id)}`,
        content: (
          <>
            <ListingImage listing={l} className="h-11 w-11 shrink-0 rounded-lg" sizes="44px" alt="" />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{l.title}</span>
              <span className="block truncate text-sm text-muted-foreground">
                {[l.type === "event" && l.date ? fmtDay(l.date) : l.category, l.location?.name].filter(Boolean).join(", ")}
              </span>
            </span>
          </>
        ),
      });
    }
    if (hits.length) {
      out.push({
        key: "all",
        to: exploreUrl(text),
        content: (
          <span className="flex flex-1 items-center gap-1.5 py-1 text-sm font-semibold text-gold">
            {hits.length === 1 ? "See the 1 result in Explore" : `See all ${hits.length} results`}
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </span>
        ),
      });
    }
    return { options: out, found: hits.length };
  }, [data, text]);

  const showing = open && !!text && !!data;
  const go = (to: string) => {
    setOpen(false);
    navigate(to);
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    go(showing && options[active] ? options[active].to : exploreUrl(text));
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape" && showing) {
      // First Escape closes the list and keeps the words.
      e.preventDefault();
      setOpen(false);
      setActive(-1);
    } else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && text) {
      e.preventDefault();
      setOpen(true);
      const n = options.length;
      if (!n) return;
      const next = e.key === "ArrowDown" ? (active + 1 >= n ? -1 : active + 1) : active < 0 ? n - 1 : active - 1;
      setActive(next);
      document.getElementById(`${listId}-${next}`)?.scrollIntoView({ block: "nearest" });
    }
  };

  return (
    <form
      role="search"
      onSubmit={submit}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
      className={cn("relative flex w-full gap-2 rounded-xl bg-background p-1.5 shadow-lg ring-1 ring-border focus-within:ring-2 focus-within:ring-gold", className)}
    >
      <label htmlFor="site-search" className="sr-only">Search events, places and things to buy</label>
      <div className="relative min-w-0 flex-1">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <input
          id="site-search"
          type="search"
          role="combobox"
          aria-expanded={showing && options.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={showing && active >= 0 ? `${listId}-${active}` : undefined}
          autoComplete="off"
          value={q}
          onFocus={() => {
            setUsed(true);
            setOpen(true);
          }}
          onChange={(e) => {
            setQ(e.target.value);
            setActive(-1);
            setOpen(true);
          }}
          onKeyDown={onKey}
          placeholder="Events, places, crafts"
          enterKeyHint="search"
          className={cn(
            "w-full rounded-lg bg-transparent pl-9 pr-2 text-base text-foreground placeholder:text-muted-foreground focus:outline-none",
            size === "lg" ? "h-12" : "h-11",
          )}
        />
      </div>
      <button type="submit" className={cn("rounded-lg bg-gold px-4 font-semibold text-gold-foreground hover:bg-gold/90 sm:px-6", size === "lg" ? "h-12" : "h-11")}>
        Search
      </button>

      <p className="sr-only" aria-live="polite">
        {showing ? (found ? `${found} ${found === 1 ? "result" : "results"}` : "No matches") : ""}
      </p>
      <div
        className={cn(
          "absolute inset-x-0 top-full z-[35] mt-2 max-h-[min(26rem,55dvh)] overflow-y-auto overscroll-contain rounded-xl border border-border bg-popover p-1.5 text-left text-popover-foreground shadow-xl",
          !showing && "hidden",
        )}
      >
        <ul id={listId} role="listbox" aria-label="Suggestions">
          {options.map((o, i) => (
            <li
              key={o.key}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              // Keep the focus in the box, so the list is still there for the click.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => go(o.to)}
              onMouseMove={() => i !== active && setActive(i)}
              className={cn("flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2 py-1.5", i === active && "bg-accent")}
            >
              {o.content}
            </li>
          ))}
        </ul>
        {showing && !options.length && (
          <p className="px-2 py-2.5 text-sm text-muted-foreground">Nothing matches "{text}" yet. Try a town, a category or a shorter word.</p>
        )}
      </div>
    </form>
  );
}
