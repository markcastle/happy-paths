import { useEffect, useState } from "react";

import {
  canPrompt,
  currentEnv,
  installHint,
  runInstallPrompt,
  startInstallCapture,
  subscribeInstall,
  type InstallEnv,
} from "@/lib/installPrompt";

/**
 * Home-screen install state for the current device, plus the action behind the
 * "Add to Home Screen" button.
 */
export function useInstallPrompt() {
  const [env, setEnv] = useState<InstallEnv>(() => currentEnv(canPrompt()));
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    startInstallCapture();
    const sync = () => setEnv(currentEnv(canPrompt()));
    sync();
    const off = subscribeInstall(sync);
    const mm = window.matchMedia?.("(display-mode: standalone)");
    mm?.addEventListener?.("change", sync);
    return () => {
      off();
      mm?.removeEventListener?.("change", sync);
    };
  }, []);

  const install = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await runInstallPrompt();
    } finally {
      setBusy(false);
    }
  };

  return { env, hint: installHint(env), busy, install };
}
