import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { MapPin, Minus, Plus, ShoppingBag, Ticket } from "lucide-react";
import type { GeoPoint, ListingType } from "@/lib/types";
import { cn } from "@/lib/utils";

/**
 * A small OpenStreetMap tile map with no library, ported from the first
 * version of the site. Drag to pan, buttons or keys to zoom, pins are real
 * buttons so they work with a keyboard.
 */

const T = 256;
const MIN_Z = 6;
const MAX_Z = 18;

const proj = (lat: number, lng: number, z: number) => {
  const s = T * 2 ** z;
  const sin = Math.sin((lat * Math.PI) / 180);
  return { x: ((lng + 180) / 360) * s, y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * s };
};
const unproj = (x: number, y: number, z: number): GeoPoint => {
  const s = T * 2 ** z;
  const n = Math.PI - (2 * Math.PI * y) / s;
  return { lat: (180 / Math.PI) * Math.atan(Math.sinh(n)), lng: (x / s) * 360 - 180 };
};

export interface MapPinData {
  id: string;
  lat: number;
  lng: number;
  type: ListingType;
  title: string;
}

export interface OsmMapHandle {
  flyTo: (p: GeoPoint, zoom?: number) => void;
  fit: (points: GeoPoint[], maxZoom?: number) => void;
}

interface Props {
  center: GeoPoint;
  zoom?: number;
  pins?: MapPinData[];
  selectedId?: string | null;
  me?: GeoPoint | null;
  onPin?: (id: string) => void;
  onTap?: (p: GeoPoint) => void;
  className?: string;
  label: string;
  /** Allow mouse-wheel zoom (full-page map only). */
  wheelZoom?: boolean;
  /** Let vertical swipes scroll the page (small embedded maps). */
  scrollFriendly?: boolean;
  /** Group pins that would overlap into one count bubble; tapping it zooms in. */
  cluster?: boolean;
}

/** Pins closer than this on screen (px) join one bubble. */
const CLUSTER_PX = 40;

const PIN_STYLE: Record<ListingType, string> = {
  event: "bg-gold text-gold-foreground",
  place: "bg-primary text-primary-foreground",
  // Black, not the "success" blue: that is the same blue as places. The map is light in both themes.
  item: "bg-black text-white",
};
const PIN_ICON = { event: Ticket, place: MapPin, item: ShoppingBag };

export const OsmMap = forwardRef<OsmMapHandle, Props>(function OsmMap(
  { center, zoom = 13, pins = [], selectedId, me, onPin, onTap, className, label, wheelZoom, scrollFriendly, cluster },
  ref,
) {
  const box = useRef<HTMLDivElement>(null);
  const pane = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [view, setView] = useState(() => ({ z: zoom, c: proj(center.lat, center.lng, zoom) }));
  const drag = useRef<{ x: number; y: number; id: number; moved: number } | null>(null);
  const dragged = useRef(false);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const zoomTo = useCallback((dz: number) => {
    setView((v) => {
      const ctr = unproj(v.c.x, v.c.y, v.z);
      const z = Math.min(MAX_Z, Math.max(MIN_Z, v.z + dz));
      return { z, c: proj(ctr.lat, ctr.lng, z) };
    });
  }, []);

  const fit = useCallback((points: GeoPoint[], maxZoom = 15) => {
    if (!points.length) return;
    const el = box.current;
    const w = (el?.clientWidth || 600) - 80;
    const h = (el?.clientHeight || 400) - 80;
    let z = maxZoom;
    for (; z > MIN_Z; z--) {
      const ps = points.map((p) => proj(p.lat, p.lng, z));
      const xs = ps.map((p) => p.x), ys = ps.map((p) => p.y);
      if (Math.max(...xs) - Math.min(...xs) <= w && Math.max(...ys) - Math.min(...ys) <= h) break;
    }
    const ps = points.map((p) => proj(p.lat, p.lng, z));
    const xs = ps.map((p) => p.x), ys = ps.map((p) => p.y);
    setView({ z, c: { x: (Math.max(...xs) + Math.min(...xs)) / 2, y: (Math.max(...ys) + Math.min(...ys)) / 2 } });
  }, []);

  useImperativeHandle(ref, () => ({
    flyTo: (p, z) => setView((v) => ({ z: z ?? v.z, c: proj(p.lat, p.lng, z ?? v.z) })),
    fit,
  }), [fit]);

  // Wheel zoom needs a non-passive listener to stop the page scrolling.
  useEffect(() => {
    const el = box.current;
    if (!el || !wheelZoom) return;
    let last = 0;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const now = Date.now();
      if (now - last < 250) return;
      last = now;
      zoomTo(e.deltaY < 0 ? 1 : -1);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [wheelZoom, zoomTo]);

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("[data-map-ui]")) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    drag.current = { x: e.clientX, y: e.clientY, id: e.pointerId, moved: 0 };
    dragged.current = false;
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    d.moved = Math.max(d.moved, Math.abs(dx) + Math.abs(dy));
    if (d.moved > 5 && !dragged.current) {
      dragged.current = true;
      box.current?.setPointerCapture(e.pointerId);
    }
    if (dragged.current && pane.current) pane.current.style.transform = `translate(${dx}px, ${dy}px)`;
  };
  const endDrag = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    if (pane.current) pane.current.style.transform = "";
    if (dragged.current) {
      const dx = e.clientX - d.x, dy = e.clientY - d.y;
      setView((v) => ({ ...v, c: { x: v.c.x - dx, y: v.c.y - dy } }));
    }
  };
  const onClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (dragged.current) {
      dragged.current = false;
      return;
    }
    const t = e.target as HTMLElement;
    if (t.closest("[data-map-ui]")) return;
    const pin = t.closest<HTMLElement>("[data-pin]");
    if (pin) {
      onPin?.(pin.dataset.pin!);
      return;
    }
    if (onTap && box.current) {
      const r = box.current.getBoundingClientRect();
      onTap(unproj(view.c.x - r.width / 2 + (e.clientX - r.left), view.c.y - r.height / 2 + (e.clientY - r.top), view.z));
    }
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== box.current) return;
    const step = 80;
    const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (moves[e.key]) {
      e.preventDefault();
      const [dx, dy] = moves[e.key];
      setView((v) => ({ ...v, c: { x: v.c.x + dx, y: v.c.y + dy } }));
    } else if (e.key === "+" || e.key === "=") zoomTo(1);
    else if (e.key === "-") zoomTo(-1);
    else if (e.key === "Enter" && onTap) onTap(unproj(view.c.x, view.c.y, view.z));
  };

  const { w, h } = size;
  const { z, c } = view;
  const x0 = c.x - w / 2, y0 = c.y - h / 2, n = 2 ** z;
  const tiles: { key: string; src: string; left: number; top: number }[] = [];
  if (w && h) {
    for (let tx = Math.floor(x0 / T); tx <= Math.floor((x0 + w) / T); tx++) {
      for (let ty = Math.floor(y0 / T); ty <= Math.floor((y0 + h) / T); ty++) {
        if (ty < 0 || ty >= n) continue;
        const wx = ((tx % n) + n) % n;
        tiles.push({ key: `${z}/${tx}/${ty}`, src: `https://tile.openstreetmap.org/${z}/${wx}/${ty}.png`, left: tx * T - x0, top: ty * T - y0 });
      }
    }
  }
  const mePt = me ? proj(me.lat, me.lng, z) : null;

  // Group pins that would sit on top of each other at this zoom. The selected pin always shows on its own.
  const groups: { pins: MapPinData[]; x: number; y: number }[] = [];
  for (const p of pins) {
    const q = proj(p.lat, p.lng, z);
    const g = cluster && p.id !== selectedId && z < MAX_Z
      ? groups.find((g) => !g.pins.some((x) => x.id === selectedId) && Math.abs(g.x - q.x) < CLUSTER_PX && Math.abs(g.y - q.y) < CLUSTER_PX)
      : undefined;
    if (g) {
      g.pins.push(p);
      g.x += (q.x - g.x) / g.pins.length;
      g.y += (q.y - g.y) / g.pins.length;
    } else groups.push({ pins: [p], x: q.x, y: q.y });
  }

  return (
    <div
      ref={box}
      role="application"
      aria-label={`${label}. Use arrow keys to move the map, plus and minus to zoom${onTap ? ", Enter to drop the pin at the centre" : ""}.`}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onClick={onClick}
      onKeyDown={onKeyDown}
      className={cn(
        "relative select-none overflow-hidden bg-[#aad3df] outline-none focus-visible:ring-2 focus-visible:ring-gold",
        onTap ? "cursor-crosshair" : "cursor-grab active:cursor-grabbing",
        className,
      )}
      style={{ touchAction: scrollFriendly ? "pan-y" : "none" }}
    >
      <div ref={pane} className="absolute inset-0 will-change-transform">
        {tiles.map((t) => (
          <img
            key={t.key}
            src={t.src}
            alt=""
            draggable={false}
            className="pointer-events-none absolute h-64 w-64 max-w-none [filter:saturate(0.85)]"
            style={{ left: t.left, top: t.top }}
          />
        ))}
        {mePt && (
          <span
            className="pointer-events-none absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-sky-500 shadow-[0_0_0_6px_rgba(14,165,233,0.25)]"
            style={{ left: mePt.x - x0, top: mePt.y - y0 }}
            aria-hidden="true"
          />
        )}
        {groups.map((g) => {
          if (g.pins.length > 1) {
            const pts = g.pins.map((p) => ({ lat: p.lat, lng: p.lng }));
            return (
              <button
                key={g.pins.map((p) => p.id).join("|")}
                type="button"
                data-map-ui
                aria-label={`${g.pins.length} listings close together. Zoom in to see them`}
                onClick={() => fit(pts, Math.min(MAX_Z, z + 4))}
                className="absolute flex h-11 w-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-white bg-[hsl(217_77%_32%)] text-sm font-bold text-white shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold focus-visible:ring-offset-2"
                style={{ left: g.x - x0, top: g.y - y0 }}
              >
                {g.pins.length}
              </button>
            );
          }
          const p = g.pins[0];
          const q = { x: g.x, y: g.y };
          const Icon = PIN_ICON[p.type];
          const sel = p.id === selectedId;
          return (
            <button
              key={p.id}
              type="button"
              data-pin={p.id}
              aria-label={p.title}
              aria-pressed={onPin ? sel : undefined}
              tabIndex={onPin ? 0 : -1}
              className={cn(
                // 44px tap target around the 32px pin.
                "group/pin absolute flex min-h-11 min-w-11 -translate-x-1/2 -translate-y-full flex-col items-center justify-end rounded-full pb-0.5 focus-visible:outline-none",
                sel && "z-10",
              )}
              style={{ left: q.x - x0, top: q.y - y0 }}
            >
              <span
                className={cn(
                  "flex items-center justify-center rounded-full border-2 border-white shadow-lg transition-transform group-focus-visible/pin:ring-2 group-focus-visible/pin:ring-gold group-focus-visible/pin:ring-offset-2",
                  PIN_STYLE[p.type],
                  sel ? "h-11 w-11" : "h-8 w-8",
                )}
              >
                <Icon className={sel ? "h-5 w-5" : "h-4 w-4"} aria-hidden="true" />
              </span>
              <span className={cn("-mt-1.5 h-2.5 w-2.5 rotate-45 border-b-2 border-r-2 border-white", PIN_STYLE[p.type])} aria-hidden="true" />
            </button>
          );
        })}
      </div>

      <div data-map-ui className="absolute right-3 top-3 flex flex-col overflow-hidden rounded-lg border border-black/10 bg-white text-slate-900 shadow">
        <button type="button" onClick={() => zoomTo(1)} className="flex h-11 w-11 items-center justify-center hover:bg-slate-100" aria-label="Zoom in">
          <Plus className="h-4 w-4" aria-hidden="true" />
        </button>
        <span className="h-px bg-slate-200" />
        <button type="button" onClick={() => zoomTo(-1)} className="flex h-11 w-11 items-center justify-center hover:bg-slate-100" aria-label="Zoom out">
          <Minus className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      <p data-map-ui className="absolute bottom-0 right-0 rounded-tl bg-white/85 px-1.5 py-0.5 text-[10px] text-slate-700">
        &copy;{" "}
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer" className="underline">
          OpenStreetMap
        </a>{" "}
        contributors
      </p>
    </div>
  );
});
