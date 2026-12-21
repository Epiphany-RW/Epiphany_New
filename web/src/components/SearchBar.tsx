import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, ArrowUpLeft, Clock, Search, Sparkles, X } from "lucide-react";
import { ListingImage } from "@/components/ListingImage";
import { useStoreQuery } from "@/hooks/use-store";
import { CATEGORY_ICON, TYPES } from "@/lib/constants";
import { fmtDay } from "@/lib/format";
import { completions, forgetSearch, markWords, recentSearches, rememberSearch, runSearch, searchCategories } from "@/lib/search";
import { listListings } from "@/lib/store";
import type { Listing } from "@/lib/types";
import { cn } from "@/lib/utils";

interface Option {
  key: string;
  to: string;
  /** Saved as a recent search when picked. */
  remember?: string;
  content: ReactNode;
}

const NONE: Listing[] = [];
export const searchUrl = (q: string) => `/search${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ""}`;

/** Searches offered before anything is typed; only those that find something are shown. */
export const STARTERS = ["Events this weekend", "Events this month", "Things to do in Kigali", "Museums", "Hiking", "Gorillas", "Lake Kivu", "Concerts", "Genocide memorials"];

/** Text with the matched words in bold, the way search engines show them. */
export function Marked({ text, terms }: { text: string; terms: string[] }) {
  return (
    <>
      {markWords(text, terms).map((p, i) => (p.mark ? <b key={i} className="font-semibold text-foreground">{p.text}</b> : <span key={i}>{p.text}</span>))}
    </>
  );
}

/** A completion: what was typed stays plain, the rest is bold (as on Google). */
function Completion({ typed, full }: { typed: string; full: string }) {
  const same = full.toLowerCase().startsWith(typed.toLowerCase()) ? typed.length : 0;
  return (
    <span className="min-w-0 flex-1 truncate">
      <span className="font-normal text-muted-foreground">{full.slice(0, same)}</span>
      <b className="font-semibold text-foreground">{full.slice(same)}</b>
    </span>
  );
}

const iconBox = "flex h-11 w-11 shrink-0 items-center justify-center rounded-lg";

/**
 * Search box with suggestions while typing: ways to finish the word, spelling
 * fixes, matching categories and listings. Enter opens the results page (or
 * the suggestion picked with the arrow keys). Before anything is typed it
 * offers recent searches (kept on this device) and searches that find something.
 */
export function SearchBar({ className, size = "md", initial = "", autoFocus }: { className?: string; size?: "md" | "lg"; initial?: string; autoFocus?: boolean }) {
  const navigate = useNavigate();
  const listId = useId();
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState(initial);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [recent, setRecent] = useState<string[]>([]);
  // Listings load the first time the box is used, not with the page.
  const [used, setUsed] = useState(!!initial || !!autoFocus);
  const { data } = useStoreQuery<Listing[] | null>(() => (used ? listListings() : Promise.resolve(null)), [used]);
  const text = q.trim();

  useEffect(() => {
    if (autoFocus) inputRef.current?.focus({ preventScroll: true });
  }, [autoFocus]);

  const { options, found, heading } = useMemo(() => {
    const all = data ?? NONE;
    if (!data) return { options: [] as Option[], found: 0, heading: "" };

    // Nothing typed: recent searches, then searches worth trying.
    if (!text) {
      const out: Option[] = recent.map((r) => ({
        key: `r-${r}`,
        to: searchUrl(r),
        remember: r,
        content: (
          <>
            <span className={cn(iconBox, "bg-secondary text-muted-foreground")}><Clock className="h-4 w-4" aria-hidden="true" /></span>
            <span className="min-w-0 flex-1 truncate">{r}</span>
          </>
        ),
      }));
      for (const s of STARTERS) {
        if (out.length >= 8) break;
        if (recent.some((r) => r.toLowerCase() === s.toLowerCase())) continue;
        if (!runSearch(all, s, { exact: true }).results.length) continue;
        out.push({
          key: `s-${s}`,
          to: searchUrl(s),
          remember: s,
          content: (
            <>
              <span className={cn(iconBox, "bg-gold/15 text-gold")}><Sparkles className="h-4 w-4" aria-hidden="true" /></span>
              <span className="min-w-0 flex-1 truncate">{s}</span>
            </>
          ),
        });
      }
      return { options: out, found: 0, heading: recent.length ? "Recent searches" : "Try searching for" };
    }

    const r = runSearch(all, q);
    const hits = r.results.length ? r.results : r.partial;
    const out: Option[] = [];

    // The search itself first, as on Google: Enter does the same.
    out.push({
      key: "q",
      to: searchUrl(text),
      remember: text,
      content: (
        <>
          <span className={cn(iconBox, "text-muted-foreground")}><Search className="h-4 w-4" aria-hidden="true" /></span>
          <span className="min-w-0 flex-1 truncate font-medium">{text}</span>
          <ArrowUpLeft className="h-4 w-4 shrink-0 rotate-90 text-muted-foreground" aria-hidden="true" />
        </>
      ),
    });
    if (r.fixed) {
      out.push({
        key: "fix",
        to: searchUrl(r.fixed),
        remember: r.fixed,
        content: (
          <>
            <span className={cn(iconBox, "text-gold")}><Sparkles className="h-4 w-4" aria-hidden="true" /></span>
            <span className="min-w-0 flex-1 truncate">Did you mean <b className="font-semibold italic">{r.fixed}</b>?</span>
          </>
        ),
      });
    }
    for (const c of completions(all, q, 3)) {
      if (c.toLowerCase() === text.toLowerCase()) continue;
      out.push({
        key: `c-${c}`,
        to: searchUrl(c),
        remember: c,
        content: (
          <>
            <span className={cn(iconBox, "text-muted-foreground")}><Search className="h-4 w-4" aria-hidden="true" /></span>
            <Completion typed={text} full={c} />
          </>
        ),
      });
    }
    for (const c of searchCategories(all, r.fixed ?? q).slice(0, 2)) {
      const Icon = CATEGORY_ICON[c.category] ?? TYPES[c.type].icon;
      out.push({
        key: `cat-${c.type}-${c.category}`,
        to: `/explore?type=${c.type}&cat=${encodeURIComponent(c.category)}`,
        content: (
          <>
            <span className={cn(iconBox, "bg-gold/15 text-gold")}><Icon className="h-5 w-5" aria-hidden="true" /></span>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{c.category}</span>
              <span className="block truncate text-sm text-muted-foreground">{c.count} in {TYPES[c.type].plural}</span>
            </span>
          </>
        ),
      });
    }
    for (const l of hits.slice(0, 5)) {
      out.push({
        key: l.id,
        to: `/listing/${encodeURIComponent(l.id)}`,
        content: (
          <>
            <ListingImage listing={l} className="h-11 w-11 shrink-0 rounded-lg" sizes="44px" alt="" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-foreground/90"><Marked text={l.title} terms={r.highlight} /></span>
              <span className="block truncate text-sm text-muted-foreground">
                {[TYPES[l.type].label, l.type === "event" && l.date ? fmtDay(l.date) : l.category, l.location?.name].filter(Boolean).join(" · ")}
              </span>
            </span>
          </>
        ),
      });
    }
    if (hits.length) {
      out.push({
        key: "all",
        to: searchUrl(text),
        remember: text,
        content: (
          <span className="flex flex-1 items-center gap-1.5 py-1 text-sm font-semibold text-gold">
            {hits.length === 1 ? "See the result" : `See all ${hits.length} results`}
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </span>
        ),
      });
    }
    return { options: out, found: hits.length, heading: "" };
  }, [data, text, q, recent]);

  const showing = open && !!data && options.length > 0;
  const go = (o: { to: string; remember?: string }) => {
    if (o.remember) rememberSearch(o.remember);
    setOpen(false);
    inputRef.current?.blur();
    navigate(o.to);
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (showing && options[active]) return go(options[active]);
    if (!text) return inputRef.current?.focus();
    go({ to: searchUrl(text), remember: text });
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape" && showing) {
      // First Escape closes the list and keeps the words.
      e.preventDefault();
      setOpen(false);
      setActive(-1);
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setOpen(true);
      const n = options.length;
      if (!n) return;
      const next = e.key === "ArrowDown" ? (active + 1 >= n ? -1 : active + 1) : active < 0 ? n - 1 : active - 1;
      setActive(next);
      document.getElementById(`${listId}-${next}`)?.scrollIntoView({ block: "nearest" });
    }
  };
  const openList = () => {
    setUsed(true);
    setRecent(recentSearches());
    setOpen(true);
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
      <label htmlFor={inputId} className="sr-only">Search events, places and things to buy</label>
      <div className="relative min-w-0 flex-1">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <input
          ref={inputRef}
          id={inputId}
          data-site-search=""
          type="search"
          role="combobox"
          aria-expanded={showing}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={showing && active >= 0 ? `${listId}-${active}` : undefined}
          autoComplete="off"
          value={q}
          onFocus={openList}
          onClick={() => !open && openList()}
          onChange={(e) => {
            setQ(e.target.value);
            setActive(-1);
            setOpen(true);
          }}
          onKeyDown={onKey}
          placeholder="Try concerts, hiking or Musanze"
          enterKeyHint="search"
          className={cn(
            "w-full rounded-lg bg-transparent pl-9 text-base text-foreground placeholder:text-muted-foreground focus:outline-none [&::-webkit-search-cancel-button]:hidden",
            // Room for the clear button only once there is something to clear.
            q ? "pr-10" : "pr-1",
            size === "lg" ? "h-12" : "h-11",
          )}
        />
        {q && (
          <button
            type="button"
            onClick={() => {
              setQ("");
              setActive(-1);
              inputRef.current?.focus();
            }}
            className="absolute right-0 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground"
            aria-label="Clear search"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>
      <button type="submit" className={cn("rounded-lg bg-gold px-4 font-semibold text-gold-foreground hover:bg-gold/90 sm:px-6", size === "lg" ? "h-12" : "h-11")}>
        Search
      </button>

      <p className="sr-only" aria-live="polite">
        {showing && text ? (found ? `${found} ${found === 1 ? "result" : "results"}` : "No matches yet") : ""}
      </p>
      <div
        className={cn(
          "absolute inset-x-0 top-full z-[35] mt-2 max-h-[min(30rem,60dvh)] overflow-y-auto overscroll-contain rounded-xl border border-border bg-popover p-1.5 text-left text-popover-foreground shadow-xl",
          !showing && "hidden",
        )}
      >
        {heading && (
          <div className="flex items-center justify-between px-2 pb-1 pt-1.5">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{heading}</p>
            {recent.length > 0 && (
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  recent.forEach(forgetSearch);
                  setRecent([]);
                  inputRef.current?.focus();
                }}
                className="min-h-11 rounded-md px-3 text-xs font-medium text-gold hover:underline"
              >
                Clear
              </button>
            )}
          </div>
        )}
        <ul id={listId} role="listbox" aria-label="Suggestions">
          {options.map((o, i) => (
            <li
              key={o.key}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              // Keep the focus in the box, so the list is still there for the click.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => go(o)}
              onMouseMove={() => i !== active && setActive(i)}
              className={cn("flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2 py-1", i === active && "bg-accent")}
            >
              {o.content}
            </li>
          ))}
        </ul>
        {text && found === 0 && (
          <p className="px-2 py-2.5 text-sm text-muted-foreground">Nothing matches "{text}" yet. Press Search to see related ideas.</p>
        )}
      </div>
    </form>
  );
}
