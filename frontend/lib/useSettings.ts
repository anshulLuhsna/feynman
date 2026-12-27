"use client";

import { useCallback, useEffect, useState } from "react";
import { DEFAULTS, loadSettings, prefersStill, saveSettings, type Settings } from "./settings";

/** The page is prerendered, so saved settings arrive just after the first paint. */
export function useSettings() {
  const [settings, setSettings] = useState<Settings>(DEFAULTS);
  const [still, setStill] = useState(false);

  useEffect(() => {
    const saved = loadSettings();
    setSettings(saved);
    setStill(prefersStill(saved));
  }, []);

  const change = useCallback((part: Partial<Settings>) => {
    setSettings((old) => {
      const next = { ...old, ...part };
      saveSettings(next);
      return next;
    });
  }, []);

  return { settings, change, still };
}
