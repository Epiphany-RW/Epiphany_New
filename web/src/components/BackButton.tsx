import type { MouseEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * True when the previous history entry is a page of this app. React Router
 * keeps its own index in history.state (0 on the first page of the visit), so
 * this is false after opening a shared link or a page in a new tab.
 */
export function hasAppHistory() {
  const idx = (window.history.state as { idx?: unknown } | null)?.idx;
  return typeof idx === "number" && idx > 0;
}

/** Go back to where the person came from inside the app, else to `fallback`. */
export function useGoBack(fallback: string) {
  const navigate = useNavigate();
  return (opts: { replace?: boolean } = {}) => {
    if (hasAppHistory()) navigate(-1);
    else navigate(fallback, { replace: opts.replace });
  };
}

/**
 * The one back control used on child pages (public and admin). A real link to
 * the parent page, so it also works opened in a new tab; when there is history
 * inside the app it goes back instead, keeping filters and scroll.
 */
export function BackButton({ fallback, direct, label = "Back", className, labelClassName }: { fallback: string; direct?: boolean; label?: string; className?: string; labelClassName?: string }) {
  const navigate = useNavigate();
  const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    // direct: always the fallback, replacing this page (the sign-in page goes back to the page that sent you).
    if (direct) {
      e.preventDefault();
      navigate(fallback, { replace: true });
      return;
    }
    if (hasAppHistory()) {
      e.preventDefault();
      navigate(-1);
    }
  };
  return (
    <Link to={fallback} onClick={onClick} className={cn("inline-flex items-center gap-1.5 rounded-lg font-medium", className)} aria-label={label === "Back" ? "Go back" : label}>
      <ArrowLeft className="h-5 w-5 shrink-0" aria-hidden="true" />
      <span className={labelClassName}>{label}</span>
    </Link>
  );
}
