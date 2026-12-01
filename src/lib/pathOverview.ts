import { VectorTile } from "@mapbox/vector-tile";
import { PbfReader } from "pbf";
import type { Feature, FeatureCollection } from "geojson";

export const OVERVIEW_MIN_ZOOM = 10;
/**
 * The provider only ships the full path network in zoom-14 tiles: zoom 12
 * holds roughly 3% of the paths and zoom 13 about 16% (measured at Welwyn).
 * So the vector detail source starts here and wider views use the overview.
 */
export const DETAIL_MIN_ZOOM = 14;
export const OVERVIEW_MAX_ZOOM = DETAIL_MIN_ZOOM + 0.5;
/** Tile zooms tried for the overview, most complete first. */
export const OVERVIEW_TILE_ZOOMS = [14, 13, 12] as const;
export const OVERVIEW_TILE_LIMIT = 160;
export const OVERVIEW_FEATURE_LIMIT = 30000;
export const OVERVIEW_CACHE_LIMIT = 400;
export const PATH_TILE_TEMPLATE =
  "https://tiles.openfreemap.org/planet/20260816_080001_pt/{z}/{x}/{y}.pbf";

interface Bounds { west: number; east: number; south: number; north: number }
export interface OverviewTile { x: number; y: number; z: number; key: string }

function tileRange(bounds: Bounds, z: number) {
  const n = 2 ** z;
  const xAt = (lng: number) => Math.max(0, Math.min(n - 1, Math.floor((lng + 180) / 360 * n)));
  const yAt = (lat: number) => {
    const radians = Math.max(-85, Math.min(85, lat)) * Math.PI / 180;
    return Math.max(0, Math.min(n - 1, Math.floor((1 - Math.asinh(Math.tan(radians)) / Math.PI) / 2 * n)));
  };
  return { west: xAt(bounds.west), east: xAt(bounds.east), north: yAt(bounds.north), south: yAt(bounds.south) };
}

/** Number of tiles at zoom z needed to cover the whole view. */
export function overviewTileCount(bounds: Bounds, z: number): number {
  const r = tileRange(bounds, z);
  return (r.east - r.west + 1) * (r.south - r.north + 1);
}

/** Tiles at zoom z for the view, nearest the centre first, capped. */
export function overviewTiles(bounds: Bounds, z: number = OVERVIEW_TILE_ZOOMS[OVERVIEW_TILE_ZOOMS.length - 1] ?? 12): OverviewTile[] {
  const { west, east, north, south } = tileRange(bounds, z);
  const cx = (west + east) / 2, cy = (north + south) / 2;
  const radius = Math.ceil(Math.sqrt(OVERVIEW_TILE_LIMIT) / 2) + 1;
  const tiles: OverviewTile[] = [];
  // Bound planning as well as fetching, even for an unexpectedly huge viewport.
  for (let x = Math.max(west, Math.floor(cx) - radius); x <= Math.min(east, Math.ceil(cx) + radius); x++) {
    for (let y = Math.max(north, Math.floor(cy) - radius); y <= Math.min(south, Math.ceil(cy) + radius); y++) {
      tiles.push({ x, y, z, key: `${z}/${x}/${y}` });
    }
  }
  return tiles.sort((a, b) => (a.x - cx) ** 2 + (a.y - cy) ** 2 - (b.x - cx) ** 2 - (b.y - cy) ** 2)
    .slice(0, OVERVIEW_TILE_LIMIT);
}

/** Use the most complete tile zoom that covers the whole view within the cap. */
export function planOverview(bounds: Bounds): OverviewTile[] {
  const z = OVERVIEW_TILE_ZOOMS.find((zoom) => overviewTileCount(bounds, zoom) <= OVERVIEW_TILE_LIMIT)
    ?? OVERVIEW_TILE_ZOOMS[OVERVIEW_TILE_ZOOMS.length - 1] ?? 12;
  return overviewTiles(bounds, z);
}

export function cappedOverview(features: Feature[]): FeatureCollection {
  return { type: "FeatureCollection", features: features.slice(0, OVERVIEW_FEATURE_LIMIT) };
}

export function workerSafeFeature(feature: Feature): Feature {
  return { ...feature, properties: { ...feature.properties } };
}

export function createOverviewLoader() {
  const cache = new Map<string, Feature[]>();
  return async (bounds: Bounds, signal: AbortSignal, publish: (data: FeatureCollection) => void) => {
    const wanted = planOverview(bounds);
    const collect = () => cappedOverview(wanted.flatMap((tile) => cache.get(tile.key) ?? []));
    const cached = collect();
    if (cached.features.length) publish(cached);
    let cursor = 0;
    await Promise.all(Array.from({ length: 6 }, async () => {
      while (!signal.aborted) {
        const tile = wanted[cursor++];
        if (!tile) return;
        if (cache.has(tile.key)) {
          const existing = cache.get(tile.key);
          if (existing) { cache.delete(tile.key); cache.set(tile.key, existing); }
          continue;
        }
        try {
          const url = PATH_TILE_TEMPLATE.replace("{z}", String(tile.z))
            .replace("{x}", String(tile.x)).replace("{y}", String(tile.y));
          const response = await fetch(url, { signal });
          if (!response.ok) continue;
          const parsed = new VectorTile(new PbfReader(new Uint8Array(await response.arrayBuffer())));
          const layer = parsed.layers["transportation"];
          const features: Feature[] = [];
          if (layer) for (let i = 0; i < layer.length; i++) {
            const feature = layer.feature(i);
            if (feature.type !== 2 || !["path", "track"].includes(String(feature.properties["class"]))) continue;
            const geojson = feature.toGeoJSON(tile.x, tile.y, tile.z);
            // The decoder uses null-prototype property bags; MapLibre's worker
            // serializer requires ordinary objects with a constructor.
            features.push(workerSafeFeature(geojson));
            if (features.length >= OVERVIEW_FEATURE_LIMIT) break;
          }
          cache.set(tile.key, features);
          while (cache.size > OVERVIEW_CACHE_LIMIT) {
            const oldest = cache.keys().next().value;
            if (oldest === undefined) break;
            cache.delete(oldest);
          }
          if (!signal.aborted) publish(collect());
        } catch {
          // A failed tile must never clear the already displayed paths.
        }
      }
    }));
  };
}