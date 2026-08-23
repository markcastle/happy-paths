/**
 * Offline tile caching: saves the map tiles for an area into the Cache API so
 * the map still works with no signal. A service worker serves them back.
 */

export const TILE_CACHE = "waymark-tiles-v2";

/** Saved tiles are refreshed after this long, and the cache is capped. */
export const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
export const MAX_TILES = 12000;
const STAMP = "x-waymark-cached";

async function stamp(res: Response) {
  const headers = new Headers(res.headers);
  headers.set(STAMP, String(Date.now()));
  // Fetch has already decoded compressed responses. Keeping the original
  // encoding headers would make cached vector tiles fail on the next load.
  headers.delete("content-encoding");
  headers.delete("content-length");
  const body = await res.blob();
  return new Response(body, { status: res.status, statusText: res.statusText, headers });
}

function cachedAt(res: Response | undefined) {
  const raw = res?.headers.get(STAMP);
  const n = raw ? Number(raw) : NaN;
  return Number.isFinite(n) ? n : 0;
}

function isStale(res: Response | undefined) {
  return Date.now() - cachedAt(res) > MAX_AGE_MS;
}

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
  force = false,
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
        if (force || !existing || isStale(existing)) {
          const res = await fetch(url, {
            mode: "cors",
            cache: force ? "reload" : "default",
            signal: signal ?? null,
          });
          if (res.ok) {
            await cache.put(url, await stamp(res));
            stored++;
          } else if (existing) {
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
  await pruneOfflineTiles();
  return stored;
}

/**
 * Drop expired tiles and trim the cache back to MAX_TILES, oldest first, so
 * storage can't grow without limit.
 */
export async function pruneOfflineTiles(): Promise<{ removed: number }> {
  if (!offlineSupported()) return { removed: 0 };
  const cache = await caches.open(TILE_CACHE);
  const keys = await cache.keys();
  const entries: { req: Request; at: number }[] = [];
  let removed = 0;

  for (const req of keys) {
    const res = await cache.match(req, { ignoreVary: true });
    const at = cachedAt(res ?? undefined);
    // Long-expired tiles are deleted outright; merely stale ones are kept so
    // the map still works offline until they can be refreshed.
    if (!res || Date.now() - at > MAX_AGE_MS * 2) {
      await cache.delete(req);
      removed++;
      continue;
    }
    entries.push({ req, at });
  }

  if (entries.length > MAX_TILES) {
    entries.sort((a, b) => a.at - b.at);
    for (const e of entries.slice(0, entries.length - MAX_TILES)) {
      await cache.delete(e.req);
      removed++;
    }
  }
  return { removed };
}

export async function offlineStats(): Promise<{
  tiles: number;
  bytes: number;
  oldest: number | null;
  stale: number;
}> {
  if (!offlineSupported()) return { tiles: 0, bytes: 0, oldest: null, stale: 0 };
  const cache = await caches.open(TILE_CACHE);
  const keys = await cache.keys();
  let bytes = 0;
  let oldest: number | null = null;
  let stale = 0;
  for (const req of keys) {
    const res = await cache.match(req, { ignoreVary: true });
    const at = cachedAt(res ?? undefined);
    if (at && (oldest === null || at < oldest)) oldest = at;
    if (isStale(res ?? undefined)) stale++;
  }
  try {
    const est = await navigator.storage?.estimate?.();
    bytes = est?.usage ?? 0;
  } catch {
    bytes = 0;
  }
  return { tiles: keys.length, bytes, oldest, stale };
}

export async function clearOfflineTiles() {
  if (!offlineSupported()) return;
  await caches.delete(TILE_CACHE);
}

export function formatAge(ts: number | null) {
  if (!ts) return "";
  const days = Math.floor((Date.now() - ts) / (24 * 60 * 60 * 1000));
  if (days <= 0) return "saved today";
  if (days === 1) return "saved yesterday";
  return `saved ${days} days ago`;
}

export function formatBytes(bytes: number) {
  if (!bytes) return "0 MB";
  const mb = bytes / (1024 * 1024);
  return mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${mb.toFixed(0)} MB`;
}
