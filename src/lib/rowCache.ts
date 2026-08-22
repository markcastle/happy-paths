import { fetchRightsOfWay, type Bbox, type RowFeature } from "./overpass";

/** Fixed geographic grid so tiles are stable across pans and can be cached. */
export const TILE_DEG = 0.04;

export interface TileId {
  x: number;
  y: number;
}

export function tileKey(t: TileId) {
  return `${t.x}/${t.y}`;
}

export function tileBbox(t: TileId): Bbox {
  return {
    west: t.x * TILE_DEG,
    east: (t.x + 1) * TILE_DEG,
    south: t.y * TILE_DEG,
    north: (t.y + 1) * TILE_DEG,
  };
}

/** Tiles covering a bbox, expanded by `pad` tiles on every side (prefetch ring). */
export function tilesForBbox(bbox: Bbox, pad = 0): TileId[] {
  const x0 = Math.floor(bbox.west / TILE_DEG) - pad;
  const x1 = Math.floor(bbox.east / TILE_DEG) + pad;
  const y0 = Math.floor(bbox.south / TILE_DEG) - pad;
  const y1 = Math.floor(bbox.north / TILE_DEG) + pad;
  const out: TileId[] = [];
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) out.push({ x, y });
  return out;
}

type TileState = "pending" | "ready" | "failed";

interface TileEntry {
  state: TileState;
  features: RowFeature[];
  attempts: number;
  touched: number;
}

const MAX_TILES = 400;
const MAX_CONCURRENCY = 2;
const MAX_ATTEMPTS = 4;

export interface CacheStats {
  loaded: number;
  pending: number;
}

/**
 * Background-prefetching tile cache for rights of way.
 * Tiles are fetched one at a time (low concurrency to stay friendly to Overpass),
 * nearest-first, and retried quietly with backoff so panning never blocks on a retry.
 */
export class RowTileCache {
  private tiles = new Map<string, TileEntry>();
  private queue: TileId[] = [];
  private inflight = 0;
  private centre: [number, number] = [0, 0];
  private disposed = false;

  constructor(
    private onChange: (stats: CacheStats) => void,
    private onData: () => void,
  ) {}

  dispose() {
    this.disposed = true;
    this.queue = [];
  }

  /** Request tiles for the viewport plus a prefetch ring; returns immediately. */
  request(bbox: Bbox, pad = 1) {
    if (this.disposed) return;
    this.centre = [(bbox.west + bbox.east) / 2, (bbox.south + bbox.north) / 2];
    const wanted = tilesForBbox(bbox, pad);
    const now = Date.now();
    for (const t of wanted) {
      const key = tileKey(t);
      const entry = this.tiles.get(key);
      if (entry) {
        entry.touched = now;
        if (entry.state === "failed" && entry.attempts < MAX_ATTEMPTS) {
          entry.state = "pending";
          this.enqueue(t);
        }
        continue;
      }
      this.tiles.set(key, { state: "pending", features: [], attempts: 0, touched: now });
      this.enqueue(t);
    }
    this.sortQueue();
    this.emit();
    this.pump();
  }

  /** Every cached feature that intersects nothing in particular — deduped by way id. */
  features(): RowFeature[] {
    const seen = new Set<number>();
    const out: RowFeature[] = [];
    for (const entry of this.tiles.values()) {
      if (entry.state !== "ready") continue;
      for (const f of entry.features) {
        if (seen.has(f.id)) continue;
        seen.add(f.id);
        out.push(f);
      }
    }
    return out;
  }

  countIn(bbox: Bbox): number {
    let n = 0;
    for (const f of this.features()) {
      const [lng, lat] = f.geometry.coordinates[0]!;
      if (lng >= bbox.west && lng <= bbox.east && lat >= bbox.south && lat <= bbox.north) n++;
    }
    return n;
  }

  stats(): CacheStats {
    let loaded = 0;
    let pending = 0;
    for (const e of this.tiles.values()) {
      if (e.state === "ready") loaded++;
      else if (e.state === "pending") pending++;
    }
    return { loaded, pending };
  }

  private emit() {
    if (!this.disposed) this.onChange(this.stats());
  }

  private enqueue(t: TileId) {
    if (!this.queue.some((q) => q.x === t.x && q.y === t.y)) this.queue.push(t);
  }

  private sortQueue() {
    const [cx, cy] = this.centre;
    this.queue.sort((a, b) => this.dist(a, cx, cy) - this.dist(b, cx, cy));
  }

  private dist(t: TileId, cx: number, cy: number) {
    const x = (t.x + 0.5) * TILE_DEG - cx;
    const y = (t.y + 0.5) * TILE_DEG - cy;
    return x * x + y * y;
  }

  private pump() {
    while (!this.disposed && this.inflight < MAX_CONCURRENCY && this.queue.length) {
      const tile = this.queue.shift()!;
      void this.run(tile);
    }
  }

  private async run(tile: TileId) {
    const key = tileKey(tile);
    const entry = this.tiles.get(key);
    if (!entry || entry.state === "ready") return;
    this.inflight++;
    entry.attempts++;
    try {
      const data = await fetchRightsOfWay(tileBbox(tile));
      if (this.disposed) return;
      entry.features = data.features;
      entry.state = "ready";
      this.evict();
      this.onData();
    } catch {
      if (this.disposed) return;
      entry.state = "failed";
      if (entry.attempts < MAX_ATTEMPTS) {
        const delay = 1500 * 2 ** (entry.attempts - 1);
        setTimeout(() => {
          const e = this.tiles.get(key);
          if (this.disposed || !e || e.state === "ready") return;
          e.state = "pending";
          this.enqueue(tile);
          this.sortQueue();
          this.emit();
          this.pump();
        }, delay);
      }
    } finally {
      this.inflight--;
      this.emit();
      this.pump();
    }
  }

  private evict() {
    if (this.tiles.size <= MAX_TILES) return;
    const ordered = [...this.tiles.entries()].sort((a, b) => a[1].touched - b[1].touched);
    for (const [key, entry] of ordered) {
      if (this.tiles.size <= MAX_TILES) break;
      if (entry.state === "pending") continue;
      this.tiles.delete(key);
    }
  }
}
