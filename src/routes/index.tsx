import { createFileRoute } from "@tanstack/react-router";
import { ClientOnly } from "@tanstack/react-router";
import { lazy, Suspense } from "react";

const RowMapView = lazy(() => import("@/components/RowMapView"));

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Waymark — Rights of Way Map for Hertfordshire" },
      {
        name: "description",
        content:
          "A fast, mobile-first map of public footpaths, bridleways and byways around Welwyn and Hertfordshire, built on open OpenStreetMap data.",
      },
      { property: "og:title", content: "Waymark — Rights of Way Map" },
      {
        property: "og:description",
        content:
          "Find public footpaths, bridleways and byways near you on a clear, mobile-first map built from open data.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

function MapFallback() {
  return (
    <div className="grid h-[100dvh] place-items-center bg-background">
      <div className="text-center">
        <p className="font-display text-2xl">Waymark</p>
        <p className="mt-1 text-sm text-muted-foreground">Loading the rights of way map…</p>
      </div>
    </div>
  );
}

function Index() {
  return (
    <main>
      <h1 className="sr-only">Waymark — rights of way map for Hertfordshire and Welwyn</h1>
      <ClientOnly fallback={<MapFallback />}>
        <Suspense fallback={<MapFallback />}>
          <RowMapView />
        </Suspense>
      </ClientOnly>
    </main>
  );
}
