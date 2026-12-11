import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { Search } from "lucide-react";
import { cn } from "@/lib/utils";

/** Search that opens Explore with the query. */
export function SearchBar({ className, size = "md" }: { className?: string; size?: "md" | "lg" }) {
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    navigate(`/explore${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ""}`);
  };
  return (
    <form role="search" onSubmit={submit} className={cn("flex w-full gap-2 rounded-xl bg-background p-1.5 shadow-lg ring-1 ring-white/10", className)}>
      <label htmlFor="site-search" className="sr-only">Search events, places and things to buy</label>
      <div className="relative flex-1">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <input
          id="site-search"
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search events, places, crafts..."
          enterKeyHint="search"
          className={cn(
            "w-full rounded-lg bg-transparent pl-9 pr-2 text-base text-foreground placeholder:text-muted-foreground focus:outline-none",
            size === "lg" ? "h-12" : "h-10",
          )}
        />
      </div>
      <button type="submit" className={cn("rounded-lg bg-gold px-4 font-semibold text-gold-foreground hover:bg-gold/90 sm:px-6", size === "lg" ? "h-12" : "h-10")}>
        Search
      </button>
    </form>
  );
}
