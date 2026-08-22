export type RowKind =
  | "public_footpath"
  | "public_bridleway"
  | "restricted_byway"
  | "byway_open_to_all_traffic"
  | "other_path";

export interface RowFeatureProps {
  id: number;
  name: string | null;
  ref: string | null;
  kind: RowKind;
  surface: string | null;
}

export interface RowFeature {
  type: "Feature";
  id: number;
  properties: RowFeatureProps;
  geometry: { type: "LineString"; coordinates: [number, number][] };
}

export interface RowCollection {
  type: "FeatureCollection";
  features: RowFeature[];
}

const OVERPASS_ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
];

function classify(tags: Record<string, string>): RowKind {
  const d = (tags["designation"] ?? "").toLowerCase();
  if (d.includes("public_footpath")) return "public_footpath";
  if (d.includes("public_bridleway")) return "public_bridleway";
  if (d.includes("restricted_byway")) return "restricted_byway";
  if (d.includes("byway_open_to_all_traffic") || d.includes("boat"))
    return "byway_open_to_all_traffic";
  const hw = tags["highway"];
  if (hw === "bridleway") return "public_bridleway";
  if (hw === "footway" || hw === "path") return "public_footpath";
  return "other_path";
}

export interface Bbox {
  south: number;
  west: number;
  north: number;
  east: number;
}

export async function fetchRightsOfWay(bbox: Bbox, signal?: AbortSignal): Promise<RowCollection> {
  const b = `${bbox.south},${bbox.west},${bbox.north},${bbox.east}`;
  const query = `[out:json][timeout:30];
(
  way["designation"~"public_footpath|public_bridleway|restricted_byway|byway_open_to_all_traffic"](${b});
  way["highway"~"^(footway|bridleway|path|track)$"]["access"!="private"](${b});
);
out geom;`;

  let lastError: unknown;
  for (const endpoint of OVERPASS_ENDPOINTS) {
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        body: "data=" + encodeURIComponent(query),
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        signal: signal ?? null,
      });
      if (!res.ok) throw new Error(`Overpass ${res.status}`);
      const json = (await res.json()) as {
        elements: Array<{
          id: number;
          type: string;
          tags?: Record<string, string>;
          geometry?: Array<{ lat: number; lon: number }>;
        }>;
      };
      const features: RowFeature[] = (json.elements ?? [])
        .filter((el) => el.type === "way" && el.geometry && el.geometry.length > 1)
        .map((el) => {
          const tags = el.tags ?? {};
          return {
            type: "Feature" as const,
            id: el.id,
            properties: {
              id: el.id,
              name: tags["name"] ?? null,
              ref: tags["prow_ref"] ?? tags["ref"] ?? null,
              kind: classify(tags),
              surface: tags["surface"] ?? null,
            },
            geometry: {
              type: "LineString" as const,
              coordinates: el.geometry!.map((g) => [g.lon, g.lat] as [number, number]),
            },
          };
        });
      return { type: "FeatureCollection", features };
    } catch (err) {
      if (signal?.aborted) throw err;
      lastError = err;
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Overpass request failed");
}

export const KIND_ORDER: RowKind[] = [
  "public_footpath",
  "public_bridleway",
  "restricted_byway",
  "byway_open_to_all_traffic",
  "other_path",
];

export const KIND_META: Record<
  RowKind,
  { label: string; short: string; color: string; dash?: [number, number] }
> = {
  public_footpath: { label: "Public footpath", short: "Footpath", color: "#d98c1f" },
  public_bridleway: { label: "Public bridleway", short: "Bridleway", color: "#2f7d5c" },
  restricted_byway: { label: "Restricted byway", short: "Byway", color: "#8a4fa0" },
  byway_open_to_all_traffic: { label: "Byway open to all traffic", short: "BOAT", color: "#b4462f" },
  other_path: { label: "Other path or track", short: "Other", color: "#8a8377", dash: [1.6, 1.4] },
};
