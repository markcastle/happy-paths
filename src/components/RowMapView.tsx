import { useEffect, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import type { Map as MlMap, MapMouseEvent } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
// Reason: built bundles do not ship maplibre's worker next to the main chunk,
// so vector (path) tiles never load. Bundle it explicitly and point maplibre at it.
import maplibreWorkerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";

import PathBottomSheet from "@/components/PathBottomSheet";
import { useInstallPrompt } from "@/hooks/useInstallPrompt";
import { KIND_META, classifyTileFeature, type RowKind } from "@/lib/rowKinds";
import { type LngLat } from "@/lib/geolocationCenter";
import { createOverviewLoader, OVERVIEW_MIN_ZOOM } from "@/lib/pathOverview";
import type { FeatureCollection } from "geojson";
import {
  WELWYN,
  applyPathFilter,
  createBaseStyle,
  defaultEnabledKinds,
  hasPathLayers,
  keepPathOverlay,
} from "@/lib/mapStyle";
import {
  clearOfflineTiles,
  downloadTiles,
  pruneOfflineTiles,
  offlineStats,
  offlineSupported,
  planArea,
  registerTileWorker,
  type DownloadProgress,
} from "@/lib/offlineTiles";

interface Selected {
  kind: RowKind;
  name: string | null;
  surface: string | null;
  foot: string | null;
  horse: string | null;
  bicycle: string | null;
}

maplibregl.setWorkerUrl(maplibreWorkerUrl);

function placeLocateMarker(map: MlMap, center: LngLat, existing: maplibregl.Marker | null) {
  existing?.remove();
  const el = document.createElement("div");
  el.className = "size-4 rounded-full bg-primary ring-4 ring-primary/25 border-2 border-card shadow";
  return new maplibregl.Marker({ element: el }).setLngLat(center).addTo(map);
}

export default function RowMapView() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MlMap | null>(null);
  const locateMarker = useRef<maplibregl.Marker | null>(null);
  const pendingCenter = useRef<LngLat | null>(null);
  const enabledRef = useRef(defaultEnabledKinds());

  const [ready, setReady] = useState(false);
  const [selected, setSelected] = useState<Selected | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [searching, setSearching] = useState(false);
  const [enabled, setEnabled] = useState<Record<RowKind, boolean>>(defaultEnabledKinds);
  enabledRef.current = enabled;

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
  const [zoomedOut, setZoomedOut] = useState(false);
  const [visiblePathCount, setVisiblePathCount] = useState(0);
  const { env: installEnv, hint: installHintText, busy: installBusy, install } = useInstallPrompt();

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

  const applyUserLocation = (map: MlMap, center: LngLat) => {
    locateMarker.current = placeLocateMarker(map, center, locateMarker.current);
    map.jumpTo({ center, zoom: Math.max(map.getZoom(), 15) });
  };

  const styleLoaded = useRef(false);

  const restoreOverlay = (map: MlMap) => {
    // Reason: before the first load MapLibre reports no layers yet, so a
    // "restore" then tries to re-add the baked-in source and throws.
    if (!styleLoaded.current) return;
    try {
      keepPathOverlay(map, enabledRef.current);
    } catch (err) {
      console.error("Failed to restore path overlay", err);
    }
  };

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    // Reason: create the map once. Recreating it when geolocation settled
    // destroyed the overlay about 5 seconds after first paint.
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: createBaseStyle(),
      center: WELWYN,
      zoom: 14.6,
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

    const loadOverview = createOverviewLoader();
    let overviewAbort: AbortController | null = null;
    let overviewTimer: ReturnType<typeof setTimeout> | undefined;
    let publishTimer: ReturnType<typeof setTimeout> | undefined;
    let pendingOverview: FeatureCollection | null = null;
    const publishOverview = () => {
      publishTimer = undefined;
      const source = map.getSource<maplibregl.GeoJSONSource>("path-overview");
      if (source && pendingOverview) source.setData(pendingOverview);
    };
    const updateOverview = () => {
      clearTimeout(overviewTimer);
      overviewAbort?.abort();
      // Warm the bounded overview even at detail zoom so zooming out does not
      // switch to an empty source while its first tiles are being downloaded.
      if (map.getZoom() < OVERVIEW_MIN_ZOOM) return;
      overviewTimer = setTimeout(() => {
        const bounds = map.getBounds();
        const controller = new AbortController();
        overviewAbort = controller;
        void loadOverview(
          { west: bounds.getWest(), east: bounds.getEast(), north: bounds.getNorth(), south: bounds.getSouth() },
          controller.signal,
          (data) => {
            pendingOverview = data;
            if (publishTimer === undefined) publishTimer = setTimeout(publishOverview, 200);
          },
        );
      }, 150);
    };

    const updateVisiblePathCount = () => {
      if (!hasPathLayers(map)) {
        restoreOverlay(map);
        return;
      }
      try {
        const features = map.queryRenderedFeatures({ layers: ["row-lines", "row-overview-lines"] });
        setVisiblePathCount(features.length);
      } catch {
        restoreOverlay(map);
      }
    };

    const selectPathAt = (e: MapMouseEvent) => {
      if (!hasPathLayers(map)) restoreOverlay(map);
      let features: maplibregl.MapGeoJSONFeature[] = [];
      try {
        features = map.queryRenderedFeatures(e.point, { layers: ["row-hit", "row-overview-hit"] });
      } catch {
        return;
      }
      const f = features[0];
      if (!f) return;
      const p = (f.properties ?? {}) as Record<string, unknown>;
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
    };

    map.on("load", () => {
      styleLoaded.current = true;
      restoreOverlay(map);
      setReady(true);
      setZoomedOut(map.getZoom() < OVERVIEW_MIN_ZOOM);
      updateOverview();
      if (pendingCenter.current) applyUserLocation(map, pendingCenter.current);
    });

    // Reason: overlay is part of the style, but if MapLibre still reapplies a
    // stylesheet without it, put source + layers back on every style event.
    map.on("style.load", () => restoreOverlay(map));
    map.on("styledata", () => {
      if (!hasPathLayers(map)) restoreOverlay(map);
    });
    map.on("sourcedata", (e) => {
      if (e.sourceId === "paths" && !hasPathLayers(map)) restoreOverlay(map);
    });
    map.on("click", selectPathAt);
    map.on("mousemove", (e: MapMouseEvent) => {
      if (!hasPathLayers(map)) {
        map.getCanvas().style.cursor = "";
        return;
      }
      try {
        const hits = map.queryRenderedFeatures(e.point, { layers: ["row-hit", "row-overview-hit"] });
        map.getCanvas().style.cursor = hits.length ? "pointer" : "";
      } catch {
        map.getCanvas().style.cursor = "";
      }
    });
    map.on("idle", updateVisiblePathCount);
    map.on("moveend", updateVisiblePathCount);
    map.on("moveend", updateOverview);
    map.on("zoomend", () => {
      setZoomedOut(map.getZoom() < OVERVIEW_MIN_ZOOM);
      updateVisiblePathCount();
    });

    const ro = new ResizeObserver(() => map.resize());
    ro.observe(containerRef.current);
    requestAnimationFrame(() => map.resize());

    return () => {
      overviewAbort?.abort();
      clearTimeout(overviewTimer);
      clearTimeout(publishTimer);
      ro.disconnect();
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!navigator.geolocation) {
      setAutoLocating(false);
      return;
    }
    let cancelled = false;
    setAutoLocating(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        if (cancelled) return;
        const center: LngLat = [position.coords.longitude, position.coords.latitude];
        pendingCenter.current = center;
        const map = mapRef.current;
        if (map) applyUserLocation(map, center);
        setAutoLocating(false);
      },
      () => {
        if (cancelled) return;
        setAutoLocating(false);
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 5 * 60 * 1000 },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  const toggle = (kind: RowKind) => {
    const next = { ...enabled, [kind]: !enabled[kind] };
    setEnabled(next);
    const map = mapRef.current;
    if (map) applyPathFilter(map, next);
  };

  const requestGeolocation = () => {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const map = mapRef.current;
        if (!map) return;
        const lngLat: LngLat = [pos.coords.longitude, pos.coords.latitude];
        applyUserLocation(map, lngLat);
      },
      (err) => {
        console.warn(err);
      },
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
        mapRef.current.easeTo({ center: [parseFloat(hit.lon), parseFloat(hit.lat)], zoom: 14.5 });
      }
    } catch (err) {
      console.error(err);
    } finally {
      setSearching(false);
    }
  };

  return (
    <div className="relative h-[100dvh] w-full overflow-hidden bg-background">
      <div ref={containerRef} style={{ position: "absolute", inset: 0 }} />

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
            onClick={requestGeolocation}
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

      <PathBottomSheet
        sheetOpen={sheetOpen}
        onToggleSheet={() => setSheetOpen((v) => !v)}
        ready={ready}
        visiblePathCount={visiblePathCount}
        enabled={enabled}
        onToggleKind={toggle}
        canOffline={canOffline}
        stats={stats}
        online={online}
        progress={progress}
        refreshing={refreshing}
        onSaveArea={() => void saveArea(false)}
        onRefreshArea={() => void refreshArea()}
        onClearOffline={() => void clearOffline()}
        onCancelSave={cancelSave}
        installStandalone={installEnv.standalone}
        installBusy={installBusy}
        installHintText={installHintText}
        onInstall={() => void install()}
      />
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
