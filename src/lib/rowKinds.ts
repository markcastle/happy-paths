/**
 * Path categories derived from OpenMapTiles vector tiles (transportation layer).
 * Rendering is instant because the tiles are pre-built — no live API queries.
 */
export type RowKind = "footpath" | "bridleway" | "cycleway" | "track" | "other_path";

export const KIND_ORDER: RowKind[] = [
  "footpath",
  "bridleway",
  "cycleway",
  "track",
  "other_path",
];

export const KIND_META: Record<RowKind, { label: string; hint: string; color: string }> = {
  footpath: {
    label: "Footpath",
    hint: "Walkers only",
    color: "hsl(28 88% 52%)",
  },
  bridleway: {
    label: "Bridleway",
    hint: "Walk, horse, cycle",
    color: "hsl(268 52% 55%)",
  },
  cycleway: {
    label: "Cycleway",
    hint: "Cycle route",
    color: "hsl(198 82% 42%)",
  },
  track: {
    label: "Track / byway",
    hint: "Farm and green lanes",
    color: "hsl(120 30% 34%)",
  },
  other_path: {
    label: "Other paths",
    hint: "Permissive and unclassified",
    color: "hsl(35 12% 45%)",
  },
};

/** MapLibre expression mapping a vector-tile feature onto a RowKind. */
export const KIND_EXPRESSION: unknown = [
  "case",
  ["any", ["==", ["get", "subclass"], "bridleway"], ["==", ["get", "horse"], "designated"]],
  "bridleway",
  ["==", ["get", "subclass"], "cycleway"],
  "cycleway",
  ["==", ["get", "class"], "track"],
  "track",
  ["in", ["get", "subclass"], ["literal", ["footway", "path", "steps"]]],
  "footpath",
  "other_path",
];

/** Same logic in TS, for the detail card after a tap. */
export function classifyTileFeature(p: Record<string, unknown>): RowKind {
  const subclass = String(p["subclass"] ?? "");
  const cls = String(p["class"] ?? "");
  if (subclass === "bridleway" || p["horse"] === "designated") return "bridleway";
  if (subclass === "cycleway") return "cycleway";
  if (cls === "track") return "track";
  if (["footway", "path", "steps"].includes(subclass)) return "footpath";
  return "other_path";
}
