/**
 * MapLibre style for Waymark. Path overlays live in the style itself so a
 * later style reapply cannot drop them. Previous versions added the overlay
 * only in the `load` handler, which is why paths vanished after ~5s.
 */
import type {
  FilterSpecification,
  LayerSpecification,
  StyleSpecification,
} from "maplibre-gl";

import { KIND_EXPRESSION, KIND_META, KIND_ORDER, type RowKind } from "./rowKinds.ts";
import { DETAIL_MIN_ZOOM, OVERVIEW_MIN_ZOOM, OVERVIEW_MAX_ZOOM, PATH_TILE_TEMPLATE } from "./pathOverview.ts";
import type { SourceSpecification } from "maplibre-gl";

export const WELWYN: [number, number] = [-0.2, 51.8];

export const PATH_LAYER_IDS = ["row-overview-casing", "row-overview-lines", "row-overview-hit", "row-casing", "row-lines", "row-hit"] as const;

export const PATH_SOURCE_ID = "paths";

/**
 * Pin the tile release. A mutable TileJSON URL caused a second source
 * transition after first paint and wiped dynamically added overlays.
 */
const VECTOR_TILE_TEMPLATE = PATH_TILE_TEMPLATE;

const PATH_CLASS_FILTER: FilterSpecification = [
  "all",
  ["==", ["geometry-type"], "LineString"],
  ["in", ["get", "class"], ["literal", ["path", "track"]]],
];

const PATH_COLOR: FilterSpecification = [
  "match",
  KIND_EXPRESSION,
  ...KIND_ORDER.flatMap((kind) => [kind, KIND_META[kind].color]),
  KIND_META.other_path.color,
] as unknown as FilterSpecification;

const PATH_SOURCE_SPEC = {
  type: "vector" as const,
  tiles: [VECTOR_TILE_TEMPLATE],
  minzoom: DETAIL_MIN_ZOOM,
  maxzoom: 14,
  attribution:
    'OpenFreeMap © OpenMapTiles Data from <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
};

export interface PathLayerHost {
  getLayer(id: string): unknown;
  addLayer(layer: LayerSpecification): void;
  getSource?(id: string): unknown;
  addSource?(id: string, source: SourceSpecification): void;
  setFilter?(id: string, filter: FilterSpecification): void;
}

/**
 * Build a kind-aware overlay filter.

 * Args:
 *   enabled (Record<RowKind, boolean>): Which path kinds should stay visible.

 * Returns:
 *   FilterSpecification: MapLibre filter for the overlay layers.
 */
export function buildPathFilter(enabled: Record<RowKind, boolean>): FilterSpecification {
  const active = KIND_ORDER.filter((kind) => enabled[kind]);
  return [
    "all",
    PATH_CLASS_FILTER,
    ["in", KIND_EXPRESSION, ["literal", active]],
  ] as FilterSpecification;
}

/**
 * Overlay layer specs painted above the OSM raster.

 * Returns:
 *   LayerSpecification[]: Casing, coloured line, and invisible hit target.
 */
export function pathLayerDefinitions(enabled: Record<RowKind, boolean> = defaultEnabledKinds()): LayerSpecification[] {
  const filter = buildPathFilter(enabled);
  return [
    {
      id: "row-overview-casing", type: "line", source: "path-overview",
      minzoom: OVERVIEW_MIN_ZOOM, maxzoom: OVERVIEW_MAX_ZOOM, filter,
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": "#ffffff", "line-width": ["interpolate", ["linear"], ["zoom"], 10, 1.75, 12, 2.5, 13, 3.5, 14, 6] },
    },
    {
      id: "row-overview-lines", type: "line", source: "path-overview",
      minzoom: OVERVIEW_MIN_ZOOM, maxzoom: OVERVIEW_MAX_ZOOM, filter,
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": PATH_COLOR as unknown as string, "line-width": ["interpolate", ["linear"], ["zoom"], 10, 0.9, 12, 1.25, 13, 2, 14, 3.5] },
    },
    {
      id: "row-overview-hit", type: "line", source: "path-overview",
      minzoom: OVERVIEW_MIN_ZOOM, maxzoom: OVERVIEW_MAX_ZOOM, filter,
      paint: { "line-opacity": 0, "line-width": 16 },
    },
    {
      id: "row-casing",
      type: "line",
      source: PATH_SOURCE_ID,
      "source-layer": "transportation",
      minzoom: DETAIL_MIN_ZOOM,
      filter,
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": "#ffffff",
        "line-opacity": 1,
        "line-width": ["interpolate", ["linear"], ["zoom"], 12, 4, 14, 6, 17, 9],
      },
    },
    {
      id: "row-lines",
      type: "line",
      source: PATH_SOURCE_ID,
      "source-layer": "transportation",
      minzoom: DETAIL_MIN_ZOOM,
      filter,
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": PATH_COLOR as unknown as string,
        "line-opacity": 1,
        "line-width": ["interpolate", ["linear"], ["zoom"], 12, 2, 14, 3.5, 17, 6],
      },
    },
    {
      id: "row-hit",
      type: "line",
      source: PATH_SOURCE_ID,
      "source-layer": "transportation",
      minzoom: DETAIL_MIN_ZOOM,
      filter,
      paint: { "line-color": "#000000", "line-opacity": 0, "line-width": 32 },
    },
  ];
}

/**
 * Default visibility for every path kind.

 * Returns:
 *   Record<RowKind, boolean>: All kinds enabled.
 */
export function defaultEnabledKinds(): Record<RowKind, boolean> {
  return {
    footpath: true,
    bridleway: true,
    cycleway: true,
    track: true,
    other_path: true,
  };
}

/**
 * Fresh style object. MapLibre mutates the style it is given, so callers
 * must not reuse a single module-level spec.

 * Returns:
 *   StyleSpecification: Basemap plus path overlay layers.
 */
export function createBaseStyle(): StyleSpecification {
  return {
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
      [PATH_SOURCE_ID]: { ...PATH_SOURCE_SPEC },
      "path-overview": { type: "geojson", data: { type: "FeatureCollection", features: [] }, tolerance: 1, maxzoom: DETAIL_MIN_ZOOM },
    },
    layers: [
      { id: "bg", type: "background", paint: { "background-color": "#f4f1e8" } },
      { id: "osm", type: "raster", source: "osm", paint: { "raster-saturation": -0.4 } },
      ...pathLayerDefinitions(),
    ],
  };
}

/**
 * Whether every overlay layer is currently on the map.

 * Args:
 *   map (PathLayerHost): Map-like object with getLayer.

 * Returns:
 *   boolean: True when casing, line, and hit layers all exist.
 */
export function hasPathLayers(map: PathLayerHost): boolean {
  return PATH_LAYER_IDS.every((id) => Boolean(map.getLayer(id)));
}

/**
 * Recreate the vector tile source if a style wipe removed it.

 * Args:
 *   map (PathLayerHost): Map-like object with getSource/addSource.

 * Returns:
 *   boolean: True when the source was added.
 */
export function ensurePathSource(map: PathLayerHost): boolean {
  if (!map.addSource) return false;
  let added = false;
  if (!map.getSource?.(PATH_SOURCE_ID)) {
    map.addSource(PATH_SOURCE_ID, { ...PATH_SOURCE_SPEC });
    added = true;
  }
  if (!map.getSource?.("path-overview")) {
    map.addSource("path-overview", { type: "geojson", data: { type: "FeatureCollection", features: [] }, tolerance: 1, maxzoom: DETAIL_MIN_ZOOM });
    added = true;
  }
  return added;
}

/**
 * Re-add any missing overlay layers. Safe to call on every styledata event.

 * Args:
 *   map (PathLayerHost): Map-like object with getLayer/addLayer.
 *   enabled (Record<RowKind, boolean>): Current kind visibility.

 * Returns:
 *   string[]: Ids of layers that were added.
 */
export function ensurePathLayers(
  map: PathLayerHost,
  enabled: Record<RowKind, boolean> = defaultEnabledKinds(),
): string[] {
  ensurePathSource(map);
  const added: string[] = [];
  for (const layer of pathLayerDefinitions(enabled)) {
    if (!map.getLayer(layer.id)) {
      map.addLayer(layer);
      added.push(layer.id);
    }
  }
  return added;
}

/**
 * Apply the current kind filter to overlay layers that exist.

 * Args:
 *   map (PathLayerHost): Map-like object with setFilter.
 *   enabled (Record<RowKind, boolean>): Current kind visibility.

 * Returns:
 *   void
 */
export function applyPathFilter(map: PathLayerHost, enabled: Record<RowKind, boolean>): void {
  if (!map.setFilter || !hasPathLayers(map)) return;
  const filter = buildPathFilter(enabled);
  for (const id of PATH_LAYER_IDS) {
    map.setFilter(id, filter);
  }
}

/**
 * Keep the overlay present after a style or source event. Idempotent.

 * Args:
 *   map (PathLayerHost): Map-like object.
 *   enabled (Record<RowKind, boolean>): Current kind visibility.

 * Returns:
 *   boolean: True when something had to be restored.
 */
export function keepPathOverlay(
  map: PathLayerHost,
  enabled: Record<RowKind, boolean> = defaultEnabledKinds(),
): boolean {
  const sourceMissing = map.getSource != null && (map.getSource(PATH_SOURCE_ID) == null || map.getSource("path-overview") == null);
  if (hasPathLayers(map) && !sourceMissing) return false;
  ensurePathLayers(map, enabled);
  applyPathFilter(map, enabled);
  return true;
}
