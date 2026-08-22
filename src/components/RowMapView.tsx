import { useCallback, useEffect, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import type { FeatureCollection } from "geojson";
import type { Map as MlMap, StyleSpecification, MapMouseEvent } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";

import {
  fetchRightsOfWay,
  KIND_META,
  KIND_ORDER,
  type Bbox,
  type RowCollection,
  type RowFeatureProps,
  type RowKind,
} from "@/lib/overpass";
import { RowTileCache, type CacheStats } from "@/lib/rowCache";
import { cn } from "@/lib/utils";

const WELWYN: [number, number] = [-0.2, 51.8];

const BASE_STYLE: StyleSpecification = {
  version: 8,
  glyphs: "https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf",
  sources: {
    osm: {
      type: "raster",
      tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
      tileSize: 256,
      maxzoom: 19,
      attribution:
        '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    },
  },
  layers: [
    { id: "bg", type: "background", paint: { "background-color": "#f4f1e8" } },
    { id: "osm", type: "raster", source: "osm", paint: { "raster-saturation": -0.35 } },
  ],
};

const EMPTY: RowCollection = { type: "FeatureCollection", features: [] };

type Status = "idle" | "loading" | "error" | "zoom";

export default function RowMapView() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MlMap | null>(null);
  const cacheRef = useRef<RowTileCache | null>(null);
  const locateMarker = useRef<maplibregl.Marker | null>(null);

  const [status, setStatus] = useState<Status>("idle");
  const [count, setCount] = useState(0);
  const [selected, setSelected] = useState<RowFeatureProps | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [searching, setSearching] = useState(false);
  const [enabled, setEnabled] = useState<Record<RowKind, boolean>>({
    public_footpath: true,
    public_bridleway: true,
    restricted_byway: true,
    byway_open_to_all_traffic: true,
    other_path: false,
  });
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;

  const applyFilter = useCallback((next: Record<RowKind, boolean>) => {
    const map = mapRef.current;
    if (!map || !map.getLayer("row-lines")) return;
    const active = KIND_ORDER.filter((k) => next[k]);
    const filter = ["in", ["get", "kind"], ["literal", active]] as unknown as maplibregl.FilterSpecification;
    map.setFilter("row-lines", filter);
    map.setFilter("row-hit", filter);
    map.setFilter("row-casing", filter);
  }, []);

  const viewBbox = useCallback((): Bbox | null => {
    const map = mapRef.current;
    if (!map) return null;
    const b = map.getBounds();
    return { south: b.getSouth(), west: b.getWest(), north: b.getNorth(), east: b.getEast() };
  }, []);

  /** Paint everything the cache currently holds; called on every tile arrival. */
  const render = useCallback(() => {
    console.log("[dbg] render", !!mapRef.current, !!cacheRef.current, !!mapRef.current?.getSource("row"));
    const map = mapRef.current;
    const cache = cacheRef.current;
    if (!map || !cache || !map.getSource("row")) return;
    const features = cache.features();
    const data: RowCollection = { type: "FeatureCollection", features };
    (map.getSource("row") as maplibregl.GeoJSONSource).setData(
      data as unknown as FeatureCollection,
    );
    const bbox = viewBbox();
    (window as unknown as Record<string, unknown>)["__rowDebug"] = { n: features.length, stats: cache.stats() };
    setCount(bbox ? cache.countIn(bbox) : features.length);
  }, [viewBbox]);

  /** Ask the cache for the viewport plus a surrounding prefetch ring. */
  const load = useCallback(() => {
    const map = mapRef.current;
    const cache = cacheRef.current;
    if (!map || !cache) return;
    console.log("[dbg] load", map.getZoom());
    if (map.getZoom() < 12) {
      setStatus("zoom");
      return;
    }
    const bbox = viewBbox();
    if (!bbox) return;
    // Wider ring when zoomed in (small tiles) so drags land on already-fetched data.
    cache.request(bbox, map.getZoom() >= 14 ? 2 : 1);
    render();
  }, [render, viewBbox]);


  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    cacheRef.current = new RowTileCache(
      (s: CacheStats) => {
        setStatus((prev) => (prev === "zoom" && (mapRef.current?.getZoom() ?? 0) < 12
          ? "zoom"
          : s.pending > 0
            ? "loading"
            : "idle"));
      },
      () => render(),
    );
    const map = new maplibregl.Map({

      container: containerRef.current,
      style: BASE_STYLE,
      center: WELWYN,
      zoom: 13.2,
      attributionControl: { compact: true },
      dragPan: true,
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
      clickTolerance: 6,
cooperativeGestures: false,
    });
    mapRef.current = map;
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "bottom-right");
    map.addControl(new maplibregl.ScaleControl({ unit: "metric" }), "bottom-left");
    map.touchZoomRotate.disableRotation();
    map.dragPan.enable({ linearity: 0.3, maxSpeed: 1400, deceleration: 2500 });
    map.touchZoomRotate.enable({ around: "center" });
    map.keyboard.enable();


    map.on("load", () => {
      map.addSource("row", { type: "geojson", data: EMPTY as unknown as FeatureCollection });
      const colorExpr: unknown = [
        "match",
        ["get", "kind"],
        ...KIND_ORDER.flatMap((k) => [k, KIND_META[k].color]),
        "#8a8377",
      ];
      map.addLayer({
        id: "row-casing",
        type: "line",
        source: "row",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": "#ffffff",
          "line-opacity": 0.85,
          "line-width": ["interpolate", ["linear"], ["zoom"], 12, 4, 17, 11],
        },
      });
      map.addLayer({
        id: "row-lines",
        type: "line",
        source: "row",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": colorExpr as maplibregl.DataDrivenPropertyValueSpecification<string>,
          "line-width": ["interpolate", ["linear"], ["zoom"], 12, 2, 17, 6],
          "line-dasharray": [1.8, 1.1],
        },
      });
      map.addLayer({
        id: "row-hit",
        type: "line",
        source: "row",
        paint: { "line-color": "#000000", "line-opacity": 0, "line-width": 22 },
      });

      applyFilter(enabledRef.current);
      void load();

      map.on("click", "row-hit", (e: MapMouseEvent & { features?: Array<{ properties: unknown }> }) => {
        const f = e.features?.[0];
        if (!f) return;
        setSelected(f.properties as unknown as RowFeatureProps);
      });
      map.on("mouseenter", "row-hit", () => {
        map.getCanvas().style.cursor = "pointer";
      });
      map.on("mouseleave", "row-hit", () => {
        map.getCanvas().style.cursor = "";
      });
    });

    const ro = new ResizeObserver(() => map.resize());
    ro.observe(containerRef.current);
    requestAnimationFrame(() => map.resize());

    // Prefetch continuously while dragging (throttled), plus a final pass on moveend.
    let lastMove = 0;
    const onMove = () => {
      const now = Date.now();
      if (now - lastMove < 450) return;
      lastMove = now;
      load();
    };
    let t: ReturnType<typeof setTimeout>;
    const onMoveEnd = () => {
      clearTimeout(t);
      t = setTimeout(() => load(), 200);
    };
    map.on("move", onMove);
    map.on("moveend", onMoveEnd);

    return () => {
      clearTimeout(t);
      ro.disconnect();
      map.off("move", onMove);
      map.off("moveend", onMoveEnd);
      cacheRef.current?.dispose();
      cacheRef.current = null;
      map.remove();
      mapRef.current = null;
    };
  }, [applyFilter, load, render]);


  const toggle = (kind: RowKind) => {
    const next = { ...enabled, [kind]: !enabled[kind] };
    setEnabled(next);
    applyFilter(next);
  };

  const locate = () => {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const map = mapRef.current;
        if (!map) return;
        const lngLat: [number, number] = [pos.coords.longitude, pos.coords.latitude];
        locateMarker.current?.remove();
        const el = document.createElement("div");
        el.className =
          "size-4 rounded-full bg-primary ring-4 ring-primary/25 border-2 border-card shadow";
        locateMarker.current = new maplibregl.Marker({ element: el }).setLngLat(lngLat).addTo(map);
        map.easeTo({ center: lngLat, zoom: Math.max(map.getZoom(), 15) });
      },
      (err) => console.warn(err),
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  const runSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = search.trim();
    if (!q) return;
    setSearching(true);
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=gb&q=${encodeURIComponent(q)}`,
      );
      const results = (await res.json()) as Array<{ lat: string; lon: string }>;
      const hit = results[0];
      if (hit && mapRef.current) {
        mapRef.current.easeTo({
          center: [parseFloat(hit.lon), parseFloat(hit.lat)],
          zoom: 14,
        });
      }
    } catch (err) {
      console.error(err);
    } finally {
      setSearching(false);
    }
  };

  const activeCount = KIND_ORDER.filter((k) => enabled[k]).length;

  return (
    <div className="relative h-[100dvh] w-full overflow-hidden bg-background">
      <div ref={containerRef} style={{ position: "absolute", inset: 0 }} />

      {/* Top bar */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-20 p-3 pt-[calc(env(safe-area-inset-top)+0.75rem)]">
        <div className="pointer-events-auto mx-auto flex max-w-xl items-center gap-2">
          <form
            onSubmit={runSearch}
            className="flex flex-1 items-center gap-2 rounded-full border border-border bg-card/95 px-4 py-2.5 shadow-float backdrop-blur"
          >
            <SearchIcon />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search a village, town or postcode"
              className="w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
              enterKeyHint="search"
            />
            {searching && (
              <span className="size-3.5 animate-spin rounded-full border-2 border-muted-foreground border-t-transparent" />
            )}
          </form>
          <button
            type="button"
            onClick={locate}
            aria-label="Find my location"
            className="grid size-11 shrink-0 place-items-center rounded-full border border-border bg-card/95 text-primary shadow-float backdrop-blur active:scale-95"
          >
            <LocateIcon />
          </button>
        </div>
        <div className="mx-auto mt-2 flex max-w-xl justify-center">
          <StatusPill status={status} count={count} onRetry={() => void load()} />
        </div>
      </div>

      {/* Selected path card */}
      {selected && (
        <div className="absolute inset-x-0 bottom-28 z-30 px-3">
          <div className="mx-auto max-w-xl rounded-2xl border border-border bg-card p-4 shadow-sheet">
            <div className="flex items-start justify-between gap-3">
              <div>
                <span
                  className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wide"
                  style={{ color: KIND_META[selected.kind]?.color }}
                >
                  <span
                    className="h-1 w-6 rounded-full"
                    style={{ backgroundColor: KIND_META[selected.kind]?.color }}
                  />
                  {KIND_META[selected.kind]?.label ?? "Path"}
                </span>
                <h2 className="font-display mt-1 text-lg leading-tight">
                  {selected.name ?? selected.ref ?? "Unnamed right of way"}
                </h2>
                <p className="mt-1 text-xs text-muted-foreground">
                  {selected.ref ? `Path ref ${selected.ref} · ` : ""}
                  {selected.surface ? `Surface: ${selected.surface}` : "Surface not recorded"}
                </p>
              </div>
              <button
                onClick={() => setSelected(null)}
                aria-label="Close"
                className="grid size-8 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground"
              >
                ✕
              </button>
            </div>
            <a
              href={`https://www.openstreetmap.org/way/${selected.id}`}
              target="_blank"
              rel="noreferrer"
              className="mt-3 inline-block text-xs font-medium text-primary underline underline-offset-4"
            >
              View source data on OpenStreetMap
            </a>
          </div>
        </div>
      )}

      {/* Bottom sheet */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20">
        <div
          className={cn(
            "pointer-events-auto relative mx-auto max-w-xl rounded-t-3xl border border-b-0 border-border bg-card shadow-sheet transition-transform duration-300",
            sheetOpen ? "translate-y-0" : "translate-y-[calc(100%-5.5rem)]",
          )}
        >
          <button
            onClick={() => setSheetOpen((v) => !v)}
            className="flex w-full items-center gap-3 px-5 pb-4 pt-3"
            aria-expanded={sheetOpen}
          >
            <span className="absolute left-1/2 top-2 h-1 w-10 -translate-x-1/2 rounded-full bg-border" />
            <div className="flex-1 text-left">
              <p className="font-display text-base leading-tight">Paths shown</p>
              <p className="text-xs text-muted-foreground">
                {activeCount} of {KIND_ORDER.length} categories · tap to {sheetOpen ? "hide" : "change"}
              </p>
            </div>
            <span className={cn("text-muted-foreground transition-transform", sheetOpen && "rotate-180")}>
              ▲
            </span>
          </button>

          <div className="px-4 pb-[calc(env(safe-area-inset-bottom)+1rem)]">
            <ul className="space-y-2">
              {KIND_ORDER.map((kind) => (
                <li key={kind}>
                  <button
                    onClick={() => toggle(kind)}
                    className={cn(
                      "flex w-full items-center gap-3 rounded-xl border px-3 py-3 text-left transition-colors",
                      enabled[kind]
                        ? "border-border bg-secondary/60"
                        : "border-transparent bg-muted/40 opacity-60",
                    )}
                  >
                    <span
                      className="h-1.5 w-8 shrink-0 rounded-full"
                      style={{ backgroundColor: KIND_META[kind].color }}
                    />
                    <span className="flex-1 text-sm font-medium">{KIND_META[kind].label}</span>
                    <span
                      className={cn(
                        "grid size-5 place-items-center rounded-md border text-[10px]",
                        enabled[kind]
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border text-transparent",
                      )}
                    >
                      ✓
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-[11px] leading-relaxed text-muted-foreground">
              Path data from OpenStreetMap contributors, rendered live for the area you are viewing.
              Always check signage on the ground; OSM data is community maintained and not the
              definitive map.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

function StatusPill({
  status,
  count,
  onRetry,
}: {
  status: Status;
  count: number;
  onRetry: () => void;
}) {
  const text =
    status === "loading"
      ? "Loading paths…"
      : status === "zoom"
        ? "Zoom in to load paths"
        : status === "error"
          ? "Couldn't load paths — tap to retry"
          : `${count} paths in view`;
  return (
    <button
      type="button"
      onClick={onRetry}
      className="pointer-events-auto rounded-full border border-border bg-card/90 px-3 py-1 text-[11px] font-medium text-muted-foreground shadow-float backdrop-blur"
    >
      {text}
    </button>
  );
}

function SearchIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-4 shrink-0 text-muted-foreground" aria-hidden>
      <path
        d="M21 21l-4.35-4.35M11 18a7 7 0 100-14 7 7 0 000 14z"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

function LocateIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-5" aria-hidden>
      <g fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
        <circle cx="12" cy="12" r="6" />
        <path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
      </g>
      <circle cx="12" cy="12" r="2" fill="currentColor" />
    </svg>
  );
}
