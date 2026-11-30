import { useState } from "react";

import { DISCOVER_APPS } from "@/lib/discoverApps";
import { KIND_META, KIND_ORDER, type RowKind } from "@/lib/rowKinds";
import { cn } from "@/lib/utils";
import type { DownloadProgress } from "@/lib/offlineTiles";
import { formatAge, formatBytes } from "@/lib/offlineTiles";

interface OfflineStats {
  tiles: number;
  bytes: number;
  oldest: number | null;
  stale: number;
}

interface PathBottomSheetProps {
  sheetOpen: boolean;
  onToggleSheet: () => void;
  ready: boolean;
  visiblePathCount: number;
  enabled: Record<RowKind, boolean>;
  onToggleKind: (kind: RowKind) => void;
  canOffline: boolean;
  stats: OfflineStats;
  online: boolean;
  progress: DownloadProgress | null;
  refreshing: boolean;
  onSaveArea: () => void;
  onRefreshArea: () => void;
  onClearOffline: () => void;
  onCancelSave: () => void;
  installStandalone: boolean;
  installBusy: boolean;
  installHintText: string | null;
  onInstall: () => void;
  onDiscoverApps: () => void;
}

export default function PathBottomSheet({
  sheetOpen,
  onToggleSheet,
  ready,
  visiblePathCount,
  enabled,
  onToggleKind,
  canOffline,
  stats,
  online,
  progress,
  refreshing,
  onSaveArea,
  onRefreshArea,
  onClearOffline,
  onCancelSave,
  installStandalone,
  installBusy,
  installHintText,
  onInstall,
  onDiscoverApps,
}: PathBottomSheetProps) {
  const [showInstallSteps, setShowInstallSteps] = useState(false);

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20">
      <div
        className={cn(
          "pointer-events-auto relative mx-auto max-w-xl rounded-t-3xl border border-b-0 border-border bg-card shadow-sheet transition-transform duration-300",
          sheetOpen ? "translate-y-0" : "translate-y-[calc(100%-7.25rem)]",
        )}
      >
        <button
          onClick={onToggleSheet}
          className="flex w-full items-center gap-3 px-5 pb-4 pt-3"
          aria-expanded={sheetOpen}
        >
          <span className="absolute left-1/2 top-2 h-1 w-10 -translate-x-1/2 rounded-full bg-border" />
          <div className="flex-1 text-left">
            <p className="font-display text-base leading-tight">Paths shown</p>
            <p className="text-xs text-muted-foreground">
              {ready
                ? visiblePathCount > 0
                  ? `${visiblePathCount} mapped path${visiblePathCount === 1 ? "" : "s"} in view`
                  : "No mapped paths in this view"
                : "Preparing path overlay…"}
            </p>
            <div className="mt-2 flex items-center gap-1.5" aria-label="Path colour key">
              {KIND_ORDER.filter((kind) => enabled[kind]).map((kind) => (
                <span
                  key={kind}
                  className="h-1.5 min-w-5 flex-1 rounded-full"
                  style={{ backgroundColor: KIND_META[kind].color }}
                  title={KIND_META[kind].label}
                />
              ))}
            </div>
          </div>
          <span className={cn("text-muted-foreground transition-transform", sheetOpen && "rotate-180")}>
            ▲
          </span>
        </button>

        <div className="px-4 pb-[calc(env(safe-area-inset-bottom)+1rem)]">
          <ul className="space-y-2">
            {KIND_ORDER.map((kind) => (
              <li key={kind}>
                <button
                  onClick={() => onToggleKind(kind)}
                  className={cn(
                    "flex w-full items-center gap-3 rounded-xl border px-3 py-3 text-left transition-colors",
                    enabled[kind]
                      ? "border-border bg-secondary/60"
                      : "border-transparent bg-muted/40 opacity-60",
                  )}
                >
                  <span
                    className="h-1.5 w-8 shrink-0 rounded-full"
                    style={{ backgroundColor: KIND_META[kind].color }}
                  />
                  <span className="flex-1">
                    <span className="block text-sm font-medium">{KIND_META[kind].label}</span>
                    <span className="block text-[11px] text-muted-foreground">{KIND_META[kind].hint}</span>
                  </span>
                  <span
                    className={cn(
                      "grid size-5 place-items-center rounded-md border text-[10px]",
                      enabled[kind]
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border text-transparent",
                    )}
                  >
                    ✓
                  </span>
                </button>
              </li>
            ))}
          </ul>

          {canOffline && (
            <div className="mt-4 rounded-xl border border-border bg-secondary/40 p-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-medium">Offline maps</p>
                  <p className="text-[11px] text-muted-foreground">
                    {stats.tiles > 0
                      ? `${stats.tiles.toLocaleString()} tiles · ${formatBytes(stats.bytes)}${
                          stats.oldest ? ` · ${formatAge(stats.oldest)}` : ""
                        }`
                      : "Save the background map on screen for poor signal"}
                  </p>
                </div>
                {!online && (
                  <span className="rounded-full bg-muted px-2 py-1 text-[10px] font-medium text-muted-foreground">
                    Offline
                  </span>
                )}
              </div>

              {progress ? (
                <div className="mt-3">
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-primary transition-[width]"
                      style={{
                        width: progress.total
                          ? `${Math.round((progress.done / progress.total) * 100)}%`
                          : "5%",
                      }}
                    />
                  </div>
                  <div className="mt-2 flex items-center justify-between text-[11px] text-muted-foreground">
                    <span>
                      {progress.total
                        ? `${refreshing ? "Refreshing" : "Saving"} ${progress.done.toLocaleString()} / ${progress.total.toLocaleString()} tiles`
                        : "Working out what to save…"}
                    </span>
                    <button onClick={onCancelSave} className="font-medium text-foreground underline">
                      Stop
                    </button>
                  </div>
                </div>
              ) : (
                <div className="mt-3 flex gap-2">
                  <button
                    onClick={onSaveArea}
                    className="flex-1 rounded-lg bg-primary px-3 py-2 text-sm font-medium text-primary-foreground active:scale-[0.98]"
                  >
                    Save this area
                  </button>
                  {stats.tiles > 0 && (
                    <button
                      onClick={onRefreshArea}
                      disabled={!online}
                      className="rounded-lg border border-border px-3 py-2 text-sm text-foreground disabled:opacity-50"
                    >
                      Refresh
                    </button>
                  )}
                  {stats.tiles > 0 && (
                    <button
                      onClick={onClearOffline}
                      className="rounded-lg border border-border px-3 py-2 text-sm text-muted-foreground"
                    >
                      Clear
                    </button>
                  )}
                </div>
              )}
              <p className="mt-2 text-[10px] leading-relaxed text-muted-foreground">
                Saves the background map for the current view and a couple of zoom levels in.
                Zoom out first for a bigger area — larger areas take longer and use more storage. Saved tiles refresh
                automatically after 30 days, and the oldest are removed once storage is full.
              </p>
            </div>
          )}

          <div className="mt-3 rounded-xl border border-border bg-secondary/40 p-3">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-sm font-medium">Home screen</p>
                <p className="text-[11px] text-muted-foreground">
                  {installStandalone
                    ? "Waymark is installed on this device."
                    : "Open Waymark full-screen from your home screen, with the maps you saved."}
                </p>
              </div>
              {installStandalone && (
                <span className="rounded-full bg-muted px-2 py-1 text-[10px] font-medium text-muted-foreground">
                  Installed
                </span>
              )}
            </div>

            {!installStandalone && (
              <button
                onClick={() => {
                  setShowInstallSteps(true);
                  onInstall();
                }}
                disabled={installBusy}
                className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-3 py-2 text-sm font-medium text-primary-foreground active:scale-[0.98] disabled:opacity-60"
              >
                <HomeIcon />
                {installBusy ? "Opening…" : "Add to Home Screen"}
              </button>
            )}

            {!installStandalone && showInstallSteps && installHintText && (
              <p className="mt-2 text-[10px] leading-relaxed text-muted-foreground">
                {installHintText}
              </p>
            )}
          </div>

          <div className="mt-3 rounded-xl border border-border bg-secondary/40 p-3">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-sm font-medium">Discover other apps</p>
                <p className="text-[11px] text-muted-foreground">
                  Hand-picked tools that go well with a walk, starting with live
                  bus times.
                </p>
              </div>
              <span className="rounded-full bg-muted px-2 py-1 text-[10px] font-medium text-muted-foreground">
                {DISCOVER_APPS.length}
              </span>
            </div>

            <button
              type="button"
              onClick={onDiscoverApps}
              className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-sm font-medium active:scale-[0.98]"
            >
              <CompassIcon />
              See the list
            </button>
          </div>

          <p className="mt-3 text-[11px] leading-relaxed text-muted-foreground">
            Path data from OpenStreetMap contributors via pre-built vector tiles. Always check
            signage on the ground; OSM is community maintained and not the definitive map.
          </p>
        </div>
      </div>
    </div>
  );
}

function CompassIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-4 shrink-0" aria-hidden>
      <g
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <circle cx="12" cy="12" r="8" />
        <path d="M14.8 9.2 13 13l-3.8 1.8L11 11z" />
      </g>
    </svg>
  );
}

function HomeIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-4" aria-hidden>
      <path
        d="M4 11.5 12 5l8 6.5M6.5 10v9h11v-9"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
