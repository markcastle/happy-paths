/**
 * Home-screen install support.
 *
 * Installability itself comes from the web app manifest
 * (public/manifest.webmanifest). Browsers that can show their own install
 * dialog fire `beforeinstallprompt`; iOS Safari never does, so there the user
 * has to use Share -> Add to Home Screen. This module keeps the captured
 * event, works out which flow a device is in, and picks the matching
 * instructions.
 */

export interface InstallEnv {
  /** Already running from a home-screen icon. */
  standalone: boolean;
  ios: boolean;
  android: boolean;
  /** The browser offered its own install dialog. */
  canPrompt: boolean;
}

export function installHint(env: InstallEnv): string | null {
  if (env.standalone || env.canPrompt) return null;
  if (env.ios) return "In Safari: tap the Share button, then Add to Home Screen.";
  return "Open your browser's menu, then tap Install app or Add to Home Screen.";
}

export function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  const mm = window.matchMedia?.("(display-mode: standalone)");
  return Boolean(mm?.matches || nav.standalone);
}

export function isIOS(): boolean {
  if (typeof navigator === "undefined") return false;
  if (/iP(hone|od|ad)/.test(navigator.userAgent)) return true;
  // iPadOS 13+ reports a desktop Mac UA but keeps touch support.
  return navigator.platform === "MacIntel" && (navigator.maxTouchPoints ?? 0) > 1;
}

export function isAndroid(): boolean {
  if (typeof navigator === "undefined") return false;
  return /Android/.test(navigator.userAgent);
}

export function currentEnv(canPrompt: boolean): InstallEnv {
  return { standalone: isStandalone(), ios: isIOS(), android: isAndroid(), canPrompt };
}

interface PromptEventLike extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

let captured: PromptEventLike | null = null;
let listening = false;
const subscribers = new Set<() => void>();

function notify() {
  for (const cb of subscribers) cb();
}

/** Start listening for the browser's install offer. Safe to call repeatedly. */
export function startInstallCapture() {
  if (listening || typeof window === "undefined") return;
  listening = true;
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    captured = event as PromptEventLike;
    notify();
  });
  window.addEventListener("appinstalled", () => {
    captured = null;
    notify();
  });
}

export function canPrompt(): boolean {
  return captured !== null;
}

export function subscribeInstall(cb: () => void): () => void {
  subscribers.add(cb);
  return () => {
    subscribers.delete(cb);
  };
}

/** Show the browser's install dialog. `unavailable` means the user must do it by hand. */
export async function runInstallPrompt(): Promise<"accepted" | "dismissed" | "unavailable"> {
  const event = captured;
  if (!event) return "unavailable";
  try {
    await event.prompt();
    const choice = await event.userChoice;
    if (choice.outcome === "accepted") captured = null;
    notify();
    return choice.outcome;
  } catch {
    return "unavailable";
  }
}
