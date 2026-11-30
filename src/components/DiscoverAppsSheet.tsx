import { useEffect, useRef } from "react";

import { DISCOVER_APPS, type DiscoverApp } from "@/lib/discoverApps";

interface DiscoverAppsSheetProps {
  open: boolean;
  onClose: () => void;
}

/**
 * Pop-up list of recommended apps. Rendered above the map, so it is mounted
 * by the map screen rather than inside the bottom sheet's own wrapper.
 */
export default function DiscoverAppsSheet({
  open,
  onClose,
}: DiscoverAppsSheetProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    panelRef.current?.focus();
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="absolute inset-0 z-40 flex items-end justify-center"
      role="dialog"
      aria-modal="true"
      aria-label="Discover other apps"
    >
      <button
        type="button"
        aria-label="Close"
        onClick={onClose}
        className="absolute inset-0 bg-foreground/35 backdrop-blur-[2px]"
      />

      <div
        ref={panelRef}
        tabIndex={-1}
        className="relative w-full max-w-xl rounded-t-3xl border border-b-0 border-border bg-card shadow-sheet outline-none"
      >
        <div className="flex items-start justify-between gap-3 px-5 pb-3 pt-4">
          <div>
            <h2 className="font-display text-lg leading-tight">
              Discover other apps
            </h2>
            <p className="mt-1 text-[11px] text-muted-foreground">
              Hand-picked tools that go well with a walk.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="grid size-8 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground"
          >
            ✕
          </button>
        </div>

        <ul className="max-h-[55dvh] space-y-2 overflow-y-auto px-4 pb-[calc(env(safe-area-inset-bottom)+1rem)]">
          {DISCOVER_APPS.map((app) => (
            <li key={app.id}>
              <a
                href={app.url}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-3 rounded-xl border border-border bg-secondary/40 px-3 py-3 transition-colors active:scale-[0.99]"
              >
                <span
                  className="grid size-10 shrink-0 place-items-center rounded-xl"
                  style={{
                    backgroundColor: app.accent,
                    color: "var(--color-card)",
                  }}
                >
                  <AppIcon icon={app.icon} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium">{app.name}</span>
                  <span className="block text-[11px] text-muted-foreground">
                    {app.tagline}
                  </span>
                  <span className="mt-0.5 block text-[11px] leading-snug text-muted-foreground">
                    {app.description}
                  </span>
                </span>
                <ExternalIcon />
              </a>
            </li>
          ))}
        </ul>

        <p className="px-5 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] text-[10px] leading-relaxed text-muted-foreground">
          Links open in a new tab. These apps are run by other people — Waymark
          isn't responsible for them.
        </p>
      </div>
    </div>
  );
}

function AppIcon({ icon }: { icon: DiscoverApp["icon"] }) {
  if (icon === "bus") {
    return (
      <svg viewBox="0 0 24 24" className="size-5" aria-hidden>
        <g
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <rect x="4.5" y="4" width="15" height="12" rx="2.5" />
          <path d="M4.5 10h15M9.5 4v6M14.5 4v6" />
          <path d="M7.5 16v2.5M16.5 16v2.5" />
        </g>
      </svg>
    );
  }

  if (icon === "cloud") {
    return (
      <svg viewBox="0 0 24 24" className="size-5" aria-hidden>
        <path
          d="M7.5 18h9.5a4 4 0 0 0 .5-7.97 6 6 0 0 0-11.4 1.5A3.5 3.5 0 0 0 7.5 18z"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 24 24" className="size-5" aria-hidden>
      <g
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <rect x="2.5" y="7.5" width="19" height="9" rx="4.5" />
        <path d="M7 12h3M8.5 10.5v3" />
        <path d="M15.5 11h.01M18 13.5h.01" />
      </g>
    </svg>
  );
}

function ExternalIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-4 shrink-0 text-muted-foreground" aria-hidden>
      <g
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M9 5H6a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-3" />
        <path d="M14 5h5v5M19 5l-8 8" />
      </g>
    </svg>
  );
}
