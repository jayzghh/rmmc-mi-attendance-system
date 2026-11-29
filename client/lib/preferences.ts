/**
 * Personal preferences (slim menu, Hoot, appearance) saved in this browser.
 *
 * writePref() saves AND tells every open part of the app right away, so a
 * change in Settings applies immediately: no page refresh. Other tabs of the
 * same browser follow through the "storage" event.
 */
import { useCallback, useEffect, useLayoutEffect, useState } from "react";
import { flushSync } from "react-dom";

export const PREF_EVENT = "rmmc:pref-change";

export function readPref<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

export function writePref<T>(key: string, value: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage blocked: the change still applies for this visit */
  }
  try {
    window.dispatchEvent(new CustomEvent(PREF_EVENT, { detail: { key, value } }));
  } catch {
    /* no window (tests) */
  }
}

/** A preference that stays in sync everywhere it is used. */
export function usePref<T>(key: string, fallback: T, normalize?: (raw: unknown) => T): [T, (value: T) => void] {
  const read = useCallback(() => {
    const v = readPref<unknown>(key, fallback);
    return normalize ? normalize(v) : (v as T);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const [value, setValue] = useState<T>(read);

  useEffect(() => {
    setValue(read());
    const onPref = (e: Event) => {
      const detail = (e as CustomEvent<{ key: string; value: unknown }>).detail;
      if (detail?.key === key) setValue(normalize ? normalize(detail.value) : (detail.value as T));
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === key) setValue(read());
    };
    window.addEventListener(PREF_EVENT, onPref);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(PREF_EVENT, onPref);
      window.removeEventListener("storage", onStorage);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, read]);

  const set = useCallback((next: T) => writePref(key, next), [key]);
  return [value, set];
}

/* ---------- appearance (light / dark) ---------- */

export type ThemeChoice = "light" | "dark" | "system";
export const themeKey = (userId: string | null | undefined) => `rmmc-theme:${userId || "guest"}`;
export const normalizeTheme = (raw: unknown): ThemeChoice => (raw === "dark" || raw === "system" ? raw : "light");

function useSystemDark(): boolean {
  const query = "(prefers-color-scheme: dark)";
  const [dark, setDark] = useState(() => {
    try {
      return window.matchMedia(query).matches;
    } catch {
      return false;
    }
  });
  useEffect(() => {
    let mq: MediaQueryList | null = null;
    try {
      mq = window.matchMedia(query);
    } catch {
      return;
    }
    const on = () => setDark(mq!.matches);
    mq.addEventListener?.("change", on);
    return () => mq?.removeEventListener?.("change", on);
  }, []);
  return dark;
}

/**
 * Dark mode for the signed-in workspace (instructor, department head, super
 * admin). While the workspace is open, <html> gets "theme-dark" so pop-ups
 * and menus rendered outside the page follow too. The home and sign-in pages
 * stay light.
 */
export function useWorkspaceTheme(userId: string | null | undefined): { dark: boolean; choice: ThemeChoice; setChoice: (c: ThemeChoice) => void } {
  const [choice, setChoice] = usePref<ThemeChoice>(themeKey(userId), "light", normalizeTheme);
  const systemDark = useSystemDark();
  const dark = choice === "dark" || (choice === "system" && systemDark);
  // layout effect: the page and <html> switch in the same frame
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("theme-dark", dark);
    root.style.colorScheme = dark ? "dark" : "";
  }, [dark]);
  useLayoutEffect(
    () => () => {
      document.documentElement.classList.remove("theme-dark");
      document.documentElement.style.colorScheme = "";
    },
    [],
  );
  return { dark, choice, setChoice };
}

/**
 * Change the look with a circle that spreads from the point that was
 * clicked (View Transitions). Falls back to an instant switch.
 */
export function revealThemeChange(apply: () => void, origin?: { x: number; y: number }): void {
  const doc = document as Document & { startViewTransition?: (cb: () => void) => { finished: Promise<void> } };
  let reduce = false;
  try {
    reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    reduce = false;
  }
  if (!doc.startViewTransition || reduce) {
    apply();
    return;
  }
  const root = document.documentElement;
  const x = origin?.x ?? window.innerWidth / 2;
  const y = origin?.y ?? window.innerHeight / 2;
  const r = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
  root.style.setProperty("--reveal-x", `${x}px`);
  root.style.setProperty("--reveal-y", `${y}px`);
  root.style.setProperty("--reveal-r", `${Math.ceil(r)}px`);
  root.classList.add("theme-reveal");
  try {
    const t = doc.startViewTransition(() => flushSync(apply));
    t.finished.catch(() => undefined).finally(() => root.classList.remove("theme-reveal"));
  } catch {
    root.classList.remove("theme-reveal");
    apply();
  }
}
