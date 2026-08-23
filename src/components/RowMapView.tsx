import { useCallback, useEffect, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import type { Map as MlMap, StyleSpecification, MapMouseEvent } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";

import {
  KIND_EXPRESSION,
  KIND_META,
  KIND_ORDER,
  classifyTileFeature,
  type RowKind,
} from "@/lib/rowKinds";
import { cn } from "@/lib/utils";
import {
  clearOfflineTiles,
  downloadTiles,
  formatAge,
  formatBytes,
  pruneOfflineTiles,
  offlineStats,
  offlineSupported,
  planArea,
  registerTileWorker,
  type DownloadProgress,
} from "@/lib/offlineTiles";

const WELWYN: [number, number] = [-0.2, 51.8];

/**
 * Pin the actual tile release instead of loading the mutable TileJSON URL.
 * This avoids a second source/configuration transition after the map has
 * already painted, which caused the path overlay to disappear on some mobile
 * browsers.
 */
const VECTOR_TILE_TEMPLATE =
  "https://tiles.openfreemap.org/planet/20260816_080001_pt/{z}/{x}/{y}.pbf";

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
    paths: {
      type: "vector",
      tiles: [VECTOR_TILE_TEMPLATE],
      minzoom: 0,
      maxzoom: 14,
      attribution: 'OpenFreeMap © OpenMapTiles Data from <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    },
  },
  layers: [
    { id: "bg", type: "background", paint: { "background-color": "#f4f1e8" } },
    { id: "osm", type: "raster", source: "osm", paint: { "raster-saturation": -0.4 } },
  ],
};

const PATH_FILTER: unknown = [
  "all",
  ["==", ["geometry-type"], "LineString"],
  ["in", ["get", "class"], ["literal", ["path", "track"]]],
];

interface Selected {
  kind: RowKind;
  name: string | null;
  surface: string | null;
  foot: string | null;
  horse: string | null;
  bicycle: string | null;
}

export default function RowMapView() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MlMap | null>(null);
  const locateMarker = useRef<maplibregl.Marker | null>(null);

  const [ready, setReady] = useState(false);
  const [selected, setSelected] = useState<Selected | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [searching, setSearching] = useState(false);
  const [enabled, setEnabled] = useState<Record<RowKind, boolean>>({
    footpath: true,
    bridleway: true,
    cycleway: true,
    track: true,
    other_path: true,
  });
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;

  // Offline map storage
  const [canOffline, setCanOffline] = useState(false);
  const [stats, setStats] = useState<{
    tiles: number;
    bytes: number;
    oldest: number | null;
    stale: number;
  }>({ tiles: 0, bytes: 0, oldest: null, stale: 0 });
  const [progress, setProgress] = useState<DownloadProgress | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const [online, setOnline] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [autoLocating, setAutoLocating] = useState(false);
  const [initialCenter, setInitialCenter] = useState<[number, number] | null>(null);
  const [zoomedOut, setZoomedOut] = useState(false);
  const [visiblePathCount, setVisiblePathCount] = useState(0);


  useEffect(() => {
    if (!offlineSupported()) return;
    setCanOffline(true);
    setOnline(navigator.onLine);
    void registerTileWorker()
      .then(() => pruneOfflineTiles())
      .then(() => offlineStats())
      .then(setStats);
    const up = () => setOnline(navigator.onLine);
    window.addEventListener("online", up);
    window.addEventListener("offline", up);
    return () => {
      window.removeEventListener("online", up);
      window.removeEventListener("offline", up);
    };
  }, []);

  const saveArea = async (force = false) => {
    const map = mapRef.current;
    if (!map || progress) return;
    const b = map.getBounds();
    const controller = new AbortController();
    abortRef.current = controller;
    setProgress({ done: 0, total: 0 });
    try {
      const urls = await planArea(
        { west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() },
        map.getZoom(),
      );
      setProgress({ done: 0, total: urls.length });
      await downloadTiles(urls, setProgress, controller.signal, force);
      setStats(await offlineStats());
    } catch (err) {
      console.error(err);
    } finally {
      abortRef.current = null;
      setProgress(null);
    }
  };

  const cancelSave = () => abortRef.current?.abort();

  const refreshArea = async () => {
    setRefreshing(true);
    try {
      await saveArea(true);
    } finally {
      setRefreshing(false);
    }
  };

  const clearOffline = async () => {
    await clearOfflineTiles();
    setStats(await offlineStats());
  };

  const applyFilter = useCallback((next: Record<RowKind, boolean>) => {
    const map = mapRef.current;
    if (!map || !map.getLayer("row-lines")) return;
    const active = KIND_ORDER.filter((k) => next[k]);
    const filter = [
      "all",
      PATH_FILTER,
      ["in", KIND_EXPRESSION, ["literal", active]],
    ] as unknown as maplibregl.FilterSpecification;
    for (const id of ["row-casing", "row-lines", "row-hit"]) {
      if (map.getLayer(id)) map.setFilter(id, filter);
    }
  }, []);

  useEffect(() => {
    if (!navigator.geolocation) {
      setInitialCenter(WELWYN);
      return;
    }
    let active = true;
    setAutoLocating(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        if (!active) return;
        setInitialCenter([position.coords.longitude, position.coords.latitude]);
        setAutoLocating(false);
      },
      () => {
        if (!active) return;
        setInitialCenter(WELWYN);
        setAutoLocating(false);
      },
      { enableHighAccuracy: false, timeout: 5000, maximumAge: 5 * 60 * 1000 },
    );
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!containerRef.current || mapRef.current || !initialCenter) return;
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: BASE_STYLE,
      center: initialCenter,
      zoom: initialCenter === WELWYN ? 14.6 : 15,
      attributionControl: { compact: true },
      dragPan: true,
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
      clickTolerance: 6,
      cooperativeGestures: false,
      fadeDuration: 0,
    });
    mapRef.current = map;
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "bottom-right");


    map.addControl(new maplibregl.ScaleControl({ unit: "metric" }), "bottom-left");
    map.touchZoomRotate.disableRotation();
    map.dragPan.enable({ linearity: 0.3, maxSpeed: 1400, deceleration: 2500 });
    map.touchZoomRotate.enable({ around: "center" });
    map.keyboard.enable();

    map.on("load", () => {
      const color = [
        "match",
        KIND_EXPRESSION,
        ...KIND_ORDER.flatMap((k) => [k, KIND_META[k].color]),
        KIND_META.other_path.color,
      ] as unknown as maplibregl.DataDrivenPropertyValueSpecification<string>;

      map.addLayer({
        id: "row-casing",
        type: "line",
        source: "paths",
        "source-layer": "transportation",
        minzoom: 12,
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": "#ffffff",
          "line-opacity": 1,
          "line-width": ["interpolate", ["linear"], ["zoom"], 12, 4, 14, 6, 17, 9],
        },
      });
      map.addLayer({
        id: "row-lines",
        type: "line",
        source: "paths",
        "source-layer": "transportation",
        minzoom: 12,
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": color,
          "line-opacity": 1,
          "line-width": ["interpolate", ["linear"], ["zoom"], 12, 2, 14, 3.5, 17, 6],
        },
      });
      map.addLayer({
        id: "row-hit",
        type: "line",
        source: "paths",
        "source-layer": "transportation",
        minzoom: 12,
        paint: { "line-color": "#000000", "line-opacity": 0, "line-width": 32 },
      });

      applyFilter(enabledRef.current);
      const updateVisiblePathCount = () => {
        const features = map.queryRenderedFeatures({ layers: ["row-lines"] });
        setVisiblePathCount(features.length);
      };
      setReady(true);
      setZoomedOut(map.getZoom() < 13.5);
      map.on("idle", updateVisiblePathCount);
      map.on("moveend", updateVisiblePathCount);
      map.on("zoomend", () => {
        setZoomedOut(map.getZoom() < 13.5);
        updateVisiblePathCount();
      });
      if (initialCenter !== WELWYN) {
        const el = document.createElement("div");
        el.className =
          "size-4 rounded-full bg-primary ring-4 ring-primary/25 border-2 border-card shadow";
        locateMarker.current = new maplibregl.Marker({ element: el }).setLngLat(initialCenter).addTo(map);
      }


      map.on("click", "row-hit", (e: MapMouseEvent & { features?: maplibregl.MapGeoJSONFeature[] }) => {
        const f = e.features?.[0];
        if (!f) return;
        const p = (f.properties ?? {}) as Record<string, unknown>;
        // Names live in a separate tile layer; look one up at the tap point.
        let name: string | null = null;
        try {
          const named = map.queryRenderedFeatures(
            [
              [e.point.x - 12, e.point.y - 12],
              [e.point.x + 12, e.point.y + 12],
            ],
            { layers: [] },
          );
          const hit = named.find(
            (n) =>
              (n as unknown as { sourceLayer?: string }).sourceLayer === "transportation_name" &&
              typeof n.properties?.["name"] === "string",
          );
          name = (hit?.properties?.["name"] as string) ?? null;
        } catch {
          name = null;
        }
        setSelected({
          kind: classifyTileFeature(p),
          name,
          surface: (p["surface"] as string) ?? null,
          foot: (p["foot"] as string) ?? null,
          horse: (p["horse"] as string) ?? null,
          bicycle: (p["bicycle"] as string) ?? null,
        });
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

    return () => {
      ro.disconnect();
      map.remove();
      mapRef.current = null;
    };
  }, [applyFilter, initialCenter]);

  const toggle = (kind: RowKind) => {
    const next = { ...enabled, [kind]: !enabled[kind] };
    setEnabled(next);
    applyFilter(next);
  };

  const requestGeolocation = (isAuto = false) => {
    if (!navigator.geolocation) {
      if (isAuto) setAutoLocating(false);
      return;
    }
    if (isAuto) setAutoLocating(true);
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
        // Do not animate through an intermediate blank map: make the initial
        // location change in one frame and let its path tiles paint once.
        if (isAuto) {
          map.jumpTo({ center: lngLat, zoom: Math.max(map.getZoom(), 15) });
        } else {
          map.easeTo({ center: lngLat, zoom: Math.max(map.getZoom(), 15) });
        }
        if (isAuto) setAutoLocating(false);
      },
      (err) => {
        console.warn(err);
        if (isAuto) setAutoLocating(false);
      },
      { enableHighAccuracy: true, timeout: isAuto ? 7000 : 10000 },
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
        mapRef.current.easeTo({ center: [parseFloat(hit.lon), parseFloat(hit.lat)], zoom: 14.5 });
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
            onClick={() => requestGeolocation(false)}
            aria-label="Find my location"
            className="grid size-11 shrink-0 place-items-center rounded-full border border-border bg-card/95 text-primary shadow-float backdrop-blur active:scale-95"
          >
            <LocateIcon />
          </button>

        </div>
        {!ready && (
          <div className="mx-auto mt-2 flex max-w-xl justify-center">
            <span className="rounded-full border border-border bg-card/90 px-3 py-1 text-[11px] font-medium text-muted-foreground shadow-float backdrop-blur">
              Preparing map…
            </span>
          </div>
        )}
        {autoLocating && (
          <div className="mx-auto mt-2 flex max-w-xl justify-center">
            <span className="rounded-full border border-border bg-card/90 px-3 py-1 text-[11px] font-medium text-primary shadow-float backdrop-blur">
              Finding your location…
            </span>
          </div>
        )}
        {ready && zoomedOut && (
          <div className="mx-auto mt-2 flex max-w-xl justify-center">
            <span className="rounded-full border border-border bg-card/90 px-3 py-1 text-[11px] font-medium text-muted-foreground shadow-float backdrop-blur">
              Zoom in to see footpaths and bridleways
            </span>
          </div>
        )}

      </div>

      {/* Selected path card */}
      {selected && (
        <div className="absolute inset-x-0 bottom-28 z-30 px-3">
          <div className="mx-auto max-w-xl rounded-2xl border border-border bg-card p-4 shadow-sheet">
            <div className="flex items-start justify-between gap-3">
              <div>
                <span
                  className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wide"
                  style={{ color: KIND_META[selected.kind].color }}
                >
                  <span
                    className="h-1 w-6 rounded-full"
                    style={{ backgroundColor: KIND_META[selected.kind].color }}
                  />
                  {KIND_META[selected.kind].label}
                </span>
                <h2 className="font-display mt-1 text-lg leading-tight">
                  {selected.name ?? "Unnamed path"}
                </h2>
                <p className="mt-1 text-xs text-muted-foreground">
                  {selected.surface ? `Surface: ${selected.surface}` : "Surface not recorded"}
                  {selected.horse === "designated" ? " · horses permitted" : ""}
                  {selected.bicycle === "designated" ? " · cycling permitted" : ""}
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
          </div>
        </div>
      )}

      {/* Bottom sheet */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20">
        <div
          className={cn(
             "pointer-events-auto relative mx-auto max-w-xl rounded-t-3xl border border-b-0 border-border bg-card shadow-sheet transition-transform duration-300",
             sheetOpen ? "translate-y-0" : "translate-y-[calc(100%-7.25rem)]",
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
                 {ready
                   ? visiblePathCount > 0
                     ? `${visiblePathCount} mapped path${visiblePathCount === 1 ? "" : "s"} in view`
                     : "No mapped paths in this view"
                   : "Preparing path overlay…"}
              </p>
               <div className="mt-2 flex items-center gap-1.5" aria-label="Path colour key">
                 {KIND_ORDER.filter((kind) => enabled[kind]).map((kind) => (
                   <span
                     key={kind}
                     className="h-1.5 min-w-5 flex-1 rounded-full"
                     style={{ backgroundColor: KIND_META[kind].color }}
                     title={KIND_META[kind].label}
                   />
                 ))}
               </div>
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
                    <span className="flex-1">
                      <span className="block text-sm font-medium">{KIND_META[kind].label}</span>
                      <span className="block text-[11px] text-muted-foreground">
                        {KIND_META[kind].hint}
                      </span>
                    </span>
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

            {canOffline && (
              <div className="mt-4 rounded-xl border border-border bg-secondary/40 p-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium">Offline maps</p>
                    <p className="text-[11px] text-muted-foreground">
                      {stats.tiles > 0
                        ? `${stats.tiles.toLocaleString()} tiles · ${formatBytes(stats.bytes)}${
                            stats.oldest ? ` · ${formatAge(stats.oldest)}` : ""
                          }`
                        : "Save the background map on screen for poor signal"}
                    </p>
                  </div>
                  {!online && (
                    <span className="rounded-full bg-muted px-2 py-1 text-[10px] font-medium text-muted-foreground">
                      Offline
                    </span>
                  )}
                </div>

                {progress ? (
                  <div className="mt-3">
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full rounded-full bg-primary transition-[width]"
                        style={{
                          width: progress.total
                            ? `${Math.round((progress.done / progress.total) * 100)}%`
                            : "5%",
                        }}
                      />
                    </div>
                    <div className="mt-2 flex items-center justify-between text-[11px] text-muted-foreground">
                      <span>
                        {progress.total
                          ? `${refreshing ? "Refreshing" : "Saving"} ${progress.done.toLocaleString()} / ${progress.total.toLocaleString()} tiles`
                          : "Working out what to save…"}
                      </span>
                      <button onClick={cancelSave} className="font-medium text-foreground underline">
                        Stop
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="mt-3 flex gap-2">
                    <button
                      onClick={() => saveArea(false)}
                      className="flex-1 rounded-lg bg-primary px-3 py-2 text-sm font-medium text-primary-foreground active:scale-[0.98]"
                    >
                      Save this area
                    </button>
                    {stats.tiles > 0 && (
                      <button
                        onClick={refreshArea}
                        disabled={!online}
                        className="rounded-lg border border-border px-3 py-2 text-sm text-foreground disabled:opacity-50"
                      >
                        Refresh
                      </button>
                    )}
                    {stats.tiles > 0 && (
                      <button
                        onClick={clearOffline}
                        className="rounded-lg border border-border px-3 py-2 text-sm text-muted-foreground"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                )}
                <p className="mt-2 text-[10px] leading-relaxed text-muted-foreground">
                  Saves the background map for the current view and a couple of zoom levels in.
                  Zoom out first for a bigger area — larger areas take longer and use more storage. Saved tiles refresh
                  automatically after 30 days, and the oldest are removed once storage is full.
                </p>
              </div>
            )}

            <p className="mt-3 text-[11px] leading-relaxed text-muted-foreground">
              Path data from OpenStreetMap contributors via pre-built vector tiles. Always check
              signage on the ground; OSM is community maintained and not the definitive map.
            </p>
          </div>
        </div>
      </div>
    </div>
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
