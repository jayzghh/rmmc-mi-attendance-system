import { useMotionValue, useReducedMotion, useTransform, type MotionValue } from "framer-motion";
import { useEffect, useRef, useState, type RefObject } from "react";
import { usePageScroll } from "./motion";

export type Box = { top: number; h: number; vh: number };

function pageTop(el: HTMLElement): number {
  let y = 0;
  for (let n: HTMLElement | null = el; n; n = n.offsetParent as HTMLElement | null) y += n.offsetTop;
  return y;
}

/** Where a section sits on the page (layout, not transforms), kept up to date. */
export function useBox(ref: RefObject<HTMLElement | null>) {
  const box = useRef<Box>({ top: 0, h: 1, vh: 800 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      box.current = { top: pageTop(el), h: Math.max(1, el.offsetHeight), vh: document.documentElement.clientHeight || window.innerHeight || 800 };
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    ro.observe(document.body);
    window.addEventListener("resize", measure);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [ref]);
  return box;
}

/**
 * Scroll progress of a tall "stage" section while its sticky frame is pinned.
 *
 * `p` (0 → 1) drives the section's own choreography.
 * - `lead`: the first screen-height of pinning belongs to the arrival of the
 *   page (the previous page closes over it), so `p` waits for it.
 * - `covered`: the last screen-height belongs to the next page's arrival;
 *   `p` is done before it and `cover` (0 → 1) runs while this page leaves.
 * The frame itself is held by CSS sticky, so nothing here moves it.
 *
 * With reduced motion nothing is pinned: `p` rests at `rest`, `cover` at 0.
 */
export function useStage(
  ref: RefObject<HTMLElement | null>,
  rest = 1,
  opts: { covered?: boolean; lead?: boolean } = {},
): { p: MotionValue<number>; cover: MotionValue<number>; still: boolean } {
  const reduce = useReducedMotion() ?? false;
  const scrollY = usePageScroll();
  const box = useBox(ref);
  const covered = !!opts.covered;
  const lead = !!opts.lead;

  const js = useTransform(scrollY, (s) => {
    const { top, h, vh } = box.current;
    const range = Math.max(1, h - vh);
    const a = lead ? vh : 0;
    const b = covered ? vh : 0;
    const span = range - a - b;
    const px = s - top;
    if (span <= 1) return px >= range / 2 ? 1 : 0;
    return Math.min(1, Math.max(0, (px - a) / span));
  });
  const cov = useTransform(scrollY, (s) => {
    if (!covered) return 0;
    const { top, h, vh } = box.current;
    const range = h - vh;
    if (range <= vh * 1.5) return 0;
    return Math.min(1, Math.max(0, (s - top - (range - vh)) / vh));
  });
  const fixed = useMotionValue(rest);
  const zero = useMotionValue(0);
  return { p: reduce ? fixed : js, cover: reduce ? zero : cov, still: reduce };
}

/**
 * Where a section's frame is on screen while it comes in or goes out, in px:
 * > 0 while it enters from below, 0 while it fills the screen (or is pinned),
 * < 0 while it leaves at the top. Clamped to one screen either way.
 */
export function useFrameTop(ref: RefObject<HTMLElement | null>): MotionValue<number> {
  const scrollY = usePageScroll();
  const box = useBox(ref);
  return useTransform(scrollY, (s) => {
    const { top, h, vh } = box.current;
    const end = top + Math.max(0, h - vh);
    const t = s < top ? top - s : s > end ? end - s : 0;
    return t > vh ? vh : t < -vh ? -vh : t;
  });
}

/**
 * Parallax: a layer that moves at `speed` times the page while its section
 * enters/leaves (1 = with the page, < 1 lags behind like something farther
 * away, > 1 runs ahead like something closer). `base` is the speed of the
 * parent it sits in. Returns a y offset in px.
 */
export function useDepth(t: MotionValue<number>, speed: number, opts: { base?: number; phase?: "in" | "out" | "both" } = {}): MotionValue<number> {
  const reduce = useReducedMotion() ?? false;
  const base = opts.base ?? 1;
  const phase = opts.phase ?? "both";
  return useTransform(t, (v) => {
    if (reduce) return 0;
    if ((phase === "in" && v < 0) || (phase === "out" && v > 0)) return 0;
    return (speed - base) * v;
  });
}

/** True on touch-first screens, where mouse-follow effects are skipped. */
export function useCoarsePointer(): boolean {
  const [coarse, setCoarse] = useState(false);
  useEffect(() => {
    try {
      setCoarse(window.matchMedia("(pointer: coarse)").matches);
    } catch {
      setCoarse(true);
    }
  }, []);
  return coarse;
}

export const ASSET = {
  seal: "/home/seal.webp",
  duo: "/home/students-duo.webp",
  aerial: "/home/campus-aerial.webp",
  aerialSmall: "/home/campus-aerial-1200.webp",
  aerialDepth: "/home/campus-aerial-depth.webp",
  duoDepth: "/home/students-duo-depth.webp",
  pair: "/home/students-pair.webp",
  single: "/home/student-single.webp",
  group: "/home/students-group.webp",
};
