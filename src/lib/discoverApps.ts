/**
 * "Discover other apps" — the hand-picked list shown in the bottom sheet.
 *
 * Browser-safe module: plain data only, no imports, so it can be used from
 * the map screen, the sheet and the node tests alike.
 */

export interface DiscoverApp {
  id: string;
  name: string;
  /** Short label under the name, e.g. "Live bus times". */
  tagline: string;
  description: string;
  /** Absolute https URL — opened in a new tab. */
  url: string;
  icon: "bus" | "cloud" | "games";
  /** A design-system token, never a literal colour. */
  accent: string;
}

export const DISCOVER_APPS: DiscoverApp[] = [
  {
    id: "omnibus",
    name: "Omnibus",
    tagline: "Live bus times",
    description:
      "Live departures from any bus stop in Great Britain. Pick your stop or find the nearest one.",
    url: "https://omnibus.thesparkyworld.com/",
    icon: "bus",
    accent: "var(--color-accent)",
  },
  {
    id: "stratus",
    name: "Stratus",
    tagline: "Backup storage",
    description:
      "Keeps your files backed up and works out the cheapest place to store them.",
    url: "https://stratus.thesparkyworld.com/",
    icon: "cloud",
    accent: "var(--color-primary)",
  },
  {
    id: "sparky-gaming",
    name: "Sparky Gaming",
    tagline: "Games",
    description:
      "An independent games studio. Play Rookery, Deka and Chem-is-try.",
    url: "https://sparkygaming.com/",
    icon: "games",
    accent: "var(--color-byway)",
  },
];
