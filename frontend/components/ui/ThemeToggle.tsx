"use client";

import { useSyncExternalStore } from "react";
import { getTheme, pickTheme, watchTheme } from "@/lib/theme";
import { Icon } from "./Icon";

export function ThemeToggle({ size = "h-11 w-11" }: { size?: string }) {
  const dark = useSyncExternalStore(watchTheme, getTheme, () => "light") === "dark";
  const label = dark ? "Switch to light theme" : "Switch to dark theme";
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={() => pickTheme(dark ? "light" : "dark")}
      className={`inline-flex items-center justify-center rounded-xl border border-line bg-card p-0 text-ink2 transition-colors hover:border-edge ${size}`}
    >
      <Icon name={dark ? "sun" : "moon"} size={20} />
    </button>
  );
}
