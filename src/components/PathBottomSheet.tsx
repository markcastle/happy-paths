import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Bus, ChevronUp, ExternalLink, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

import { KIND_META, KIND_ORDER, type RowKind } from "@/lib/rowKinds";
import { cn } from "@/lib/utils";
import type { DownloadProgress } from "@/lib/offlineTiles";
import { formatAge, formatBytes } from "@/lib/offlineTiles";
import { DISCOVER_APPS } from "@/lib/discoverApps";
import { shouldFinishSheetSwipe } from "@/lib/sheetGesture";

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
}: PathBottomSheetProps) {
  const [showInstallSteps, setShowInstallSteps] = useState(false);
  const [dragOpening, setDragOpening] = useState(false);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const headerRef = useRef<HTMLButtonElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const sheetOpenRef = useRef(sheetOpen);
  const toggleSheetRef = useRef(onToggleSheet);
  sheetOpenRef.current = sheetOpen;
  toggleSheetRef.current = onToggleSheet;

  useEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;

    type Gesture = {
      startX: number;
      startY: number;
      lastY: number;
      lastTime: number;
      velocity: number;
      offset: number;
      openTravel: number;
      inScroller: boolean;
      mode: "pending" | "dragging" | "scrolling" | "ignored";
    };

    let gesture: Gesture | null = null;
    let activeAnimation: Animation | null = null;
    let paintFrame: number | null = null;
    let displayedOffset = 0;
    let pendingOffset = 0;
    let clickTimer: ReturnType<typeof setTimeout> | null = null;
    let suppressClick = false;

    const paintOffset = (offset: number) => {
      displayedOffset = offset;
      panel.style.transform = `translate3d(0, ${offset}px, 0)`;
    };

    const scheduleOffset = (offset: number) => {
      pendingOffset = offset;
      if (paintFrame !== null) return;
      paintFrame = requestAnimationFrame(() => {
        paintFrame = null;
        paintOffset(pendingOffset);
      });
    };

    const suppressFollowingClick = () => {
      suppressClick = true;
      if (clickTimer) clearTimeout(clickTimer);
      clickTimer = setTimeout(() => {
        suppressClick = false;
        clickTimer = null;
      }, 400);
    };

    const settleTo = (target: number, onFinished: () => void) => {
      if (paintFrame !== null) {
        cancelAnimationFrame(paintFrame);
        paintFrame = null;
      }

      const start = displayedOffset;
      const finish = () => {
        paintOffset(target);
        onFinished();
      };
      const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (reducedMotion || Math.abs(target - start) < 1) {
        finish();
        return;
      }

      const distance = Math.abs(target - start);
      const animation = panel.animate(
        [
          { transform: `translate3d(0, ${start}px, 0)` },
          { transform: `translate3d(0, ${target}px, 0)` },
        ],
        {
          duration: Math.min(280, Math.max(160, 160 + distance * 0.22)),
          easing: "cubic-bezier(0.22, 1, 0.36, 1)",
          fill: "forwards",
        },
      );
      activeAnimation = animation;
      animation.onfinish = () => {
        if (activeAnimation !== animation) return;
        activeAnimation = null;
        paintOffset(target);
        animation.cancel();
        onFinished();
      };
      animation.oncancel = () => {
        if (activeAnimation === animation) activeAnimation = null;
      };
    };

    const finishGesture = (cancelled = false) => {
      if (!gesture || gesture.mode !== "dragging") {
        gesture = null;
        return;
      }

      const isOpen = sheetOpenRef.current;
      const openTravel = gesture.openTravel;
      const velocity = performance.now() - gesture.lastTime > 100 ? 0 : gesture.velocity;
      const complete =
        !cancelled && shouldFinishSheetSwipe(gesture.offset, velocity, isOpen ? "close" : "open");
      gesture = null;
      suppressFollowingClick();

      if (isOpen) {
        settleTo(complete ? panel.offsetHeight : 0, () => {
          if (complete) toggleSheetRef.current();
          paintOffset(0);
        });
      } else {
        settleTo(complete ? 0 : openTravel, () => {
          if (complete) toggleSheetRef.current();
          setDragOpening(false);
          paintOffset(0);
        });
      }
    };

    const onTouchStart = (event: TouchEvent) => {
      if (event.touches.length !== 1 || activeAnimation) return;
      const touch = event.touches[0];
      if (!touch) return;
      const target = event.target instanceof Node ? event.target : null;
      const scroller = scrollRef.current;
      const inScroller = Boolean(target && scroller?.contains(target));
      const startedPartwayDown = Boolean(
        sheetOpenRef.current && inScroller && scroller && scroller.scrollTop > 0,
      );
      gesture = {
        startX: touch.clientX,
        startY: touch.clientY,
        lastY: touch.clientY,
        lastTime: performance.now(),
        velocity: 0,
        offset: 0,
        openTravel: 0,
        inScroller,
        mode: startedPartwayDown ? "scrolling" : "pending",
      };
    };

    const onTouchMove = (event: TouchEvent) => {
      if (!gesture || gesture.mode === "scrolling" || gesture.mode === "ignored") return;
      const touch = event.touches[0];
      if (!touch) return;
      const deltaX = touch.clientX - gesture.startX;
      const deltaY = touch.clientY - gesture.startY;

      if (gesture.mode === "pending") {
        if (Math.abs(deltaX) < 6 && Math.abs(deltaY) < 6) return;
        if (Math.abs(deltaX) > Math.abs(deltaY)) {
          gesture.mode = "ignored";
          return;
        }

        const isOpen = sheetOpenRef.current;
        if (isOpen && deltaY > 0) {
          if (gesture.inScroller && (scrollRef.current?.scrollTop ?? 0) > 0) {
            gesture.mode = "scrolling";
            return;
          }
          gesture.mode = "dragging";
        } else if (!isOpen && deltaY < 0) {
          gesture.mode = "dragging";
          flushSync(() => setDragOpening(true));
          const headerHeight = headerRef.current?.offsetHeight ?? panel.offsetHeight;
          gesture.openTravel = Math.max(0, panel.offsetHeight - headerHeight);
        } else {
          gesture.mode = gesture.inScroller ? "scrolling" : "ignored";
          return;
        }
      }

      if (event.cancelable) event.preventDefault();
      const now = performance.now();
      const elapsed = now - gesture.lastTime;
      gesture.velocity = elapsed > 0 ? (touch.clientY - gesture.lastY) / elapsed : 0;
      gesture.lastY = touch.clientY;
      gesture.lastTime = now;

      if (sheetOpenRef.current) {
        gesture.offset = Math.max(0, deltaY);
        scheduleOffset(gesture.offset);
      } else {
        gesture.offset = Math.min(0, deltaY);
        scheduleOffset(
          Math.max(0, Math.min(gesture.openTravel, gesture.openTravel + gesture.offset)),
        );
      }
    };

    const onTouchEnd = () => finishGesture();
    const onTouchCancel = () => finishGesture(true);
    const onClickCapture = (event: MouseEvent) => {
      if (!suppressClick) return;
      event.preventDefault();
      event.stopPropagation();
      suppressClick = false;
      if (clickTimer) clearTimeout(clickTimer);
      clickTimer = null;
    };

    panel.addEventListener("touchstart", onTouchStart, { passive: true });
    panel.addEventListener("touchmove", onTouchMove, { passive: false });
    panel.addEventListener("touchend", onTouchEnd);
    panel.addEventListener("touchcancel", onTouchCancel);
    panel.addEventListener("click", onClickCapture, true);
    return () => {
      panel.removeEventListener("touchstart", onTouchStart);
      panel.removeEventListener("touchmove", onTouchMove);
      panel.removeEventListener("touchend", onTouchEnd);
      panel.removeEventListener("touchcancel", onTouchCancel);
      panel.removeEventListener("click", onClickCapture, true);
      if (paintFrame !== null) cancelAnimationFrame(paintFrame);
      activeAnimation?.cancel();
      if (clickTimer) clearTimeout(clickTimer);
    };
  }, []);

  useEffect(() => {
    if (!sheetOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (document.querySelector('[aria-modal="true"]')) return;
      if (event.key === "Escape") onToggleSheet();
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [sheetOpen, onToggleSheet]);

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20">
      <div
        ref={panelRef}
        className="pointer-events-auto relative mx-auto flex max-h-[min(75dvh,calc(100dvh-env(safe-area-inset-top)-4.5rem))] max-w-xl flex-col overflow-hidden rounded-t-3xl border border-b-0 border-border bg-card shadow-sheet"
        style={{
          transform: "translate3d(0, 0, 0)",
          willChange: "transform",
          touchAction: sheetOpen || dragOpening ? "pan-y" : "none",
        }}
      >
        <Button
          ref={headerRef}
          variant="ghost"
          onClick={onToggleSheet}
          className="relative grid min-h-20 w-full shrink-0 grid-cols-[minmax(0,1fr)_auto] gap-3 whitespace-normal rounded-none px-4 pb-3 pt-4"
          aria-expanded={sheetOpen || dragOpening}
          aria-controls="map-options"
          aria-label={sheetOpen ? "Close map options" : "Open map options"}
        >
          <span className="absolute left-1/2 top-2 h-1 w-10 -translate-x-1/2 rounded-full bg-border" />
          <div className="min-w-0 text-left">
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
          <span className="grid size-9 shrink-0 place-items-center rounded-full bg-secondary text-muted-foreground">
            {sheetOpen ? <X aria-hidden /> : <ChevronUp aria-hidden />}
          </span>
        </Button>

        {(sheetOpen || dragOpening) && (
          <Tabs defaultValue="paths" id="map-options" className="flex min-h-0 flex-1 flex-col">
            <div className="shrink-0 border-b border-border px-4 pb-3">
              <TabsList aria-label="Map options" className="grid h-11 w-full grid-cols-3">
                <TabsTrigger value="paths" className="h-full min-w-0 px-2">
                  Paths
                </TabsTrigger>
                <TabsTrigger value="offline" className="h-full min-w-0 px-2">
                  Offline maps
                </TabsTrigger>
                <TabsTrigger value="more" className="h-full min-w-0 px-2">
                  More
                </TabsTrigger>
              </TabsList>
            </div>
            <div
              ref={scrollRef}
              className="min-h-0 overflow-y-auto overscroll-contain touch-pan-y px-4 pb-[calc(env(safe-area-inset-bottom)+1rem)] [-webkit-overflow-scrolling:touch]"
            >
              <TabsContent value="paths" className="mt-3">
                <ul className="divide-y divide-border">
                  {KIND_ORDER.map((kind) => (
                    <li key={kind}>
                      <Button
                        variant="ghost"
                        onClick={() => onToggleKind(kind)}
                        aria-pressed={enabled[kind]}
                        className={cn(
                          "grid min-h-14 w-full grid-cols-[auto_minmax(0,1fr)_auto] gap-3 whitespace-normal rounded-lg px-2 py-2 text-left",
                          !enabled[kind] && "opacity-60",
                        )}
                      >
                        <span
                          className="h-1.5 w-8 shrink-0 rounded-full"
                          style={{ backgroundColor: KIND_META[kind].color }}
                        />
                        <span className="min-w-0">
                          <span className="block text-sm font-medium">{KIND_META[kind].label}</span>
                          <span className="block text-xs text-muted-foreground">
                            {KIND_META[kind].hint}
                          </span>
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
                      </Button>
                    </li>
                  ))}
                </ul>
              </TabsContent>
              <TabsContent value="offline" className="mt-3">
                {canOffline && (
                  <div className="pb-4">
                    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
                      <div>
                        <p className="text-sm font-medium">Offline maps</p>
                        <p className="text-xs text-muted-foreground">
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
                        <div className="mt-2 flex items-center justify-between text-xs text-muted-foreground">
                          <span>
                            {progress.total
                              ? `${refreshing ? "Refreshing" : "Saving"} ${progress.done.toLocaleString()} / ${progress.total.toLocaleString()} tiles`
                              : "Working out what to save…"}
                          </span>
                          <Button
                            variant="link"
                            size="sm"
                            onClick={onCancelSave}
                            className="font-medium text-foreground underline"
                          >
                            Stop
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className="mt-3 flex flex-wrap gap-2">
                        <Button
                          onClick={onSaveArea}
                          className="min-h-11 flex-1 rounded-lg bg-primary px-3 py-2 text-sm font-medium text-primary-foreground active:scale-[0.98]"
                        >
                          Save this area
                        </Button>
                        {stats.tiles > 0 && (
                          <Button
                            onClick={onRefreshArea}
                            disabled={!online}
                            className="rounded-lg border border-border px-3 py-2 text-sm text-foreground disabled:opacity-50"
                          >
                            Refresh
                          </Button>
                        )}
                        {stats.tiles > 0 && (
                          <Button
                            variant="outline"
                            onClick={onClearOffline}
                            className="rounded-lg border border-border px-3 py-2 text-sm text-muted-foreground"
                          >
                            Clear
                          </Button>
                        )}
                      </div>
                    )}
                    <details className="mt-3 text-xs leading-relaxed text-muted-foreground">
                      <summary className="cursor-pointer py-1 font-medium text-foreground">
                        Storage &amp; saving details
                      </summary>
                      <p className="mt-1">
                        Saves the background map for the current view and a couple of zoom levels
                        in. Zoom out first for a bigger area — larger areas take longer and use more
                        storage. Saved tiles refresh automatically after 30 days, and the oldest are
                        removed once storage is full.
                      </p>
                    </details>
                  </div>
                )}

                {!canOffline && (
                  <p className="mb-4 text-sm text-muted-foreground">
                    Offline maps aren't available in this browser.
                  </p>
                )}
                <section className="border-t border-border pt-4">
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
                    <div>
                      <p className="text-sm font-medium">Home screen</p>
                      <p className="text-xs text-muted-foreground">
                        {installStandalone
                          ? "Walking Map is installed on this device."
                          : "Open Walking Map full-screen from your home screen, with the maps you saved."}
                      </p>
                    </div>
                    {installStandalone && (
                      <span className="rounded-full bg-muted px-2 py-1 text-[10px] font-medium text-muted-foreground">
                        Installed
                      </span>
                    )}
                  </div>

                  {!installStandalone && (
                    <Button
                      onClick={() => {
                        setShowInstallSteps(true);
                        onInstall();
                      }}
                      disabled={installBusy}
                      className="mt-3 flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-primary px-3 py-2 text-sm font-medium text-primary-foreground active:scale-[0.98] disabled:opacity-60"
                    >
                      <HomeIcon />
                      {installBusy ? "Opening…" : "Add to Home Screen"}
                    </Button>
                  )}

                  {!installStandalone && showInstallSteps && installHintText && (
                    <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                      {installHintText}
                    </p>
                  )}
                </section>
              </TabsContent>
              <TabsContent value="more" className="mt-3">
                <section>
                  <p className="text-sm font-medium">Discover other apps</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Live bus times for the stop you're walking from.
                  </p>

                  <ul className="mt-3 space-y-2">
                    {DISCOVER_APPS.map((app) => (
                      <li key={app.id}>
                        <a
                          href={app.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-lg border border-border bg-secondary/40 px-3 py-3 transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-accent text-accent-foreground">
                            <Bus className="size-5" aria-hidden />
                          </span>
                          <span className="min-w-0">
                            <span className="block text-sm font-medium">{app.name}</span>
                            <span className="block text-xs text-muted-foreground">
                              {app.tagline}
                            </span>
                            <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">
                              {app.description}
                            </span>
                          </span>
                          <ExternalLink
                            className="size-4 shrink-0 text-muted-foreground"
                            aria-hidden
                          />
                        </a>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                    Opens in a new tab. Walking Map isn't responsible for other apps.
                  </p>
                </section>

                <p className="mt-4 border-t border-border pt-4 text-xs leading-relaxed text-muted-foreground">
                  Path data from OpenStreetMap contributors via pre-built vector tiles. Always check
                  signage on the ground; OSM is community maintained and not the definitive map.
                </p>
              </TabsContent>
            </div>
          </Tabs>
        )}
      </div>
    </div>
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
