// The theme follows the system until the learner picks one. The pick stays in this browser.

export type Theme = "light" | "dark";

const KEY = "feynman.theme";
const DARK = "(prefers-color-scheme: dark)";

/** Runs before the first paint, so that a dark page never flashes white. */
export const THEME_SCRIPT = `(function(){var t;try{t=localStorage.getItem("${KEY}")}catch(e){}if(t!=="light"&&t!=="dark")t=matchMedia("${DARK}").matches?"dark":"light";document.documentElement.dataset.theme=t})()`;

const listeners = new Set<() => void>();

function saved(): Theme | null {
  try {
    const value = localStorage.getItem(KEY);
    return value === "light" || value === "dark" ? value : null;
  } catch {
    return null; // storage is blocked
  }
}

function apply(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
  listeners.forEach((listener) => listener());
}

export function getTheme(): Theme {
  return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

export function pickTheme(theme: Theme): void {
  try {
    localStorage.setItem(KEY, theme);
  } catch {
    // storage is blocked, so the choice lasts until the page closes
  }
  apply(theme);
}

/** Follows the system and the other Feynman windows, such as the study doc. */
export function watchTheme(listener: () => void): () => void {
  const system = window.matchMedia(DARK);
  const onSystem = () => {
    if (!saved()) apply(system.matches ? "dark" : "light");
  };
  const onStorage = (event: StorageEvent) => {
    if (event.key === KEY || event.key === null) apply(saved() ?? (system.matches ? "dark" : "light"));
  };
  listeners.add(listener);
  system.addEventListener("change", onSystem);
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    system.removeEventListener("change", onSystem);
    window.removeEventListener("storage", onStorage);
  };
}
