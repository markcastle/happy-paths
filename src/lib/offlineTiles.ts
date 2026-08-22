/**
 * Offline tile caching: saves the map tiles for an area into the Cache API so
 * the map still works with no signal. A service worker serves them back.
 */

export const TILE_CACHE = "waymark-tiles-v1";

const RASTER_TEMPLATE = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const VECTOR_TILEJSON = "https://tiles.openfreemap.org/planet";
const VECTOR_MAXZOOM = 14;

export interface Bounds {
  west: number;
  south: number;
  east: number;
  north: number;
}

export interface DownloadProgress {
  done: number;
  total: number;
}

export function offlineSupported() {
  return typeof window !== "undefined" && "caches" in window && "serviceWorker" in navigator;
}

export async function registerTileWorker() {
  if (!offlineSupported()) return;
  try {
    await navigator.serviceWorker.register("/waymark-sw.js", { scope: "/" });
  } catch (err) {
    console.warn("offline cache unavailable", err);
  }
}

function lonToX(lon: number, z: number) {
  return Math.floor(((lon + 180) / 360) * 2 ** z);
}
function latToY(lat: number, z: number) {
  const r = (lat * Math.PI) / 180;
  return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z);
}

function tileRange(b: Bounds, z: number) {
  const max = 2 ** z - 1;
  const clamp = (v: number) => Math.min(max, Math.max(0, v));
  return {
    x0: clamp(lonToX(b.west, z)),
    x1: clamp(lonToX(b.east, z)),
    y0: clamp(latToY(b.north, z)),
    y1: clamp(latToY(b.south, z)),
  };
}

function expand(template: string, z: number, x: number, y: number) {
  return template
    .replace("{z}", String(z))
    .replace("{x}", String(x))
    .replace("{y}", String(y));
}

let vectorTemplate: string | null = null;
async function getVectorTemplate() {
  if (vectorTemplate) return vectorTemplate;
  const res = await fetch(VECTOR_TILEJSON);
  const json = (await res.json()) as { tiles?: string[] };
  vectorTemplate = json.tiles?.[0] ?? null;
  return vectorTemplate;
}

/** Build the list of tile URLs needed to use `bounds` offline around `zoom`. */
export async function planArea(bounds: Bounds, zoom: number): Promise<string[]> {
  const base = Math.round(zoom);
  const rasterZooms: number[] = [];
  for (let z = Math.max(10, base - 1); z <= Math.min(17, base + 2); z++) rasterZooms.push(z);

  const urls: string[] = [];
  for (const z of rasterZooms) {
    const { x0, x1, y0, y1 } = tileRange(bounds, z);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) urls.push(expand(RASTER_TEMPLATE, z, x, y));
  }

  const vt = await getVectorTemplate();
  if (vt) {
    for (let z = Math.max(10, base - 1); z <= VECTOR_MAXZOOM; z++) {
      const { x0, x1, y0, y1 } = tileRange(bounds, z);
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) urls.push(expand(vt, z, x, y));
    }
  }
  return urls;
}

/** Fetch and store every URL, reporting progress. Returns tiles stored. */
export async function downloadTiles(
  urls: string[],
  onProgress: (p: DownloadProgress) => void,
  signal?: AbortSignal,
): Promise<number> {
  const cache = await caches.open(TILE_CACHE);
  let done = 0;
  let stored = 0;
  const queue = [...urls];
  const total = urls.length;

  const worker = async () => {
    while (queue.length) {
      if (signal?.aborted) return;
      const url = queue.shift();
      if (!url) return;
      try {
        const existing = await cache.match(url);
        if (!existing) {
          const res = await fetch(url, { mode: "cors", signal: signal ?? null });
          if (res.ok) {
            await cache.put(url, res.clone());
            stored++;
          }
        } else {
          stored++;
        }
      } catch {
        /* skip failed tile */
      }
      done++;
      if (done % 5 === 0 || done === total) onProgress({ done, total });
    }
  };

  await Promise.all(Array.from({ length: 6 }, worker));
  onProgress({ done: total, total });
  return stored;
}

export async function offlineStats(): Promise<{ tiles: number; bytes: number }> {
  if (!offlineSupported()) return { tiles: 0, bytes: 0 };
  const cache = await caches.open(TILE_CACHE);
  const keys = await cache.keys();
  let bytes = 0;
  try {
    const est = await navigator.storage?.estimate?.();
    bytes = est?.usage ?? 0;
  } catch {
    bytes = 0;
  }
  return { tiles: keys.length, bytes };
}

export async function clearOfflineTiles() {
  if (!offlineSupported()) return;
  await caches.delete(TILE_CACHE);
}

export function formatBytes(bytes: number) {
  if (!bytes) return "0 MB";
  const mb = bytes / (1024 * 1024);
  return mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${mb.toFixed(0)} MB`;
}
