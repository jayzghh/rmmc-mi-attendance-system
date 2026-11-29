import { motion, useMotionValue, useReducedMotion, useTransform, type MotionValue } from "framer-motion";
import { usePageScroll } from "./motion";
import { createContext, forwardRef, useContext, useEffect, useRef, useState, type HTMLAttributes, type ReactNode } from "react";

/*
 * How the pages hand over to each other. Two kinds:
 *
 * Parallax (sections flow up with the page, their layers at different
 * speeds; see useDepth in useStage.ts):
 *   hero → problem      the record sheet slides off a slower desk
 *   roll call → limit   the phone runs ahead, the sample card rises early
 *   roles → reports     the cork board falls behind, its cards peel away
 *
 * Covers (the next page closes over a pinned one, held by CSS sticky):
 *   problem → roll call ink    the camera leans in, ink spreads from the phone
 *   limit → organized   blinds the next page closes in through slats
 *   organized → roles   pan    the camera pans right onto the cork board
 *
 * Smoothness rules: pages are held by CSS sticky (never moved from
 * JavaScript), every value follows the same-frame scroll position, and moves
 * only use transform and opacity.
 */
export type Exit = "push" | "pan";
export type Enter = "under" | "ink" | "blinds" | "pan";

const clamp = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const ease = (v: number) => (v < 0.5 ? 2 * v * v : 1 - Math.pow(-2 * v + 2, 2) / 2);
const easeOut = (v: number) => 1 - Math.pow(1 - v, 3);
/** where the cover (ink, slats) is complete and the arriving page fades in */
const COVERED = 0.8;

type ExitCfg = { origin: string; tf: (v: number) => string; shade: number; fadeFrom?: number };
const EXIT: Record<Exit, ExitCfg> = {
  push: { origin: "72% 56%", tf: (v) => `scale(${1 + 0.16 * v})`, shade: 0.45 },
  pan: { origin: "50% 50%", tf: (v) => `translate3d(${-34 * v}vw, 0, 0)`, shade: 0.6 },
};

/** Set by <Scene>: how far the page has arrived (0 → 1) and how. */
type Arrival = { e: MotionValue<number>; enter: Enter };
const ArriveCtx = createContext<Arrival | null>(null);

/** For layers inside an arriving page that want to arrive at their own pace. */
export function useArrival(): Arrival | null {
  return useContext(ArriveCtx);
}
export { ease as easeInOut };

type PinProps = Omit<HTMLAttributes<HTMLDivElement>, "style" | "onDrag" | "onDragStart" | "onDragEnd" | "onAnimationStart"> & {
  cover: MotionValue<number>;
  exit?: Exit;
  /** parallax offset of the whole frame, px (from useDepth) */
  depth?: MotionValue<number>;
  children: ReactNode;
};

/** The pinned frame of a stage: how it arrives (from its Scene) and how it leaves. */
export const Pin = forwardRef<HTMLDivElement, PinProps>(function Pin({ cover, exit, depth, className, children, ...rest }, ref) {
  const arrive = useContext(ArriveCtx);
  const done = useMotionValue(1);
  const still = useMotionValue(0);
  const dy = depth ?? still;
  const e = arrive?.e ?? done;
  const enter = arrive?.enter;
  const cfg = exit ? EXIT[exit] : null;

  const transform = useTransform([cover, e, dy], ([c, a, d]: number[]) => {
    const lift = d ? `translate3d(0, ${d.toFixed(1)}px, 0) ` : "";
    if (cfg && c > 0) return lift + cfg.tf(ease(c));
    if (enter && a < 1) {
      if (enter === "under") return `${lift}scale(${(1.08 - 0.08 * easeOut(a)).toFixed(4)})`;
      if (enter === "pan") return `${lift}translate3d(${((1 - ease(a)) * 100).toFixed(3)}vw, 0, 0)`;
    }
    return lift || "none";
  });
  const opacity = useTransform([cover, e], ([c, a]: number[]) => {
    let o = 1;
    if (cfg?.fadeFrom != null && c > cfg.fadeFrom) o *= 1 - (c - cfg.fadeFrom) / (1 - cfg.fadeFrom);
    if ((enter === "ink" || enter === "blinds") && a < 1) o *= clamp((a - COVERED) / (0.95 - COVERED));
    return o;
  });
  const shade = useTransform([cover, e], ([c, a]: number[]) => {
    const out = cfg ? ease(c) * cfg.shade : 0;
    const inn = enter === "under" && a < 1 ? 0.5 * (1 - easeOut(a)) : 0;
    return Math.max(out, inn);
  });
  return (
    <motion.div
      ref={ref}
      className={`h2-pin ${className ?? ""}`}
      data-exit={exit}
      style={{ transform, transformOrigin: cfg?.origin ?? "50% 50%", opacity }}
      {...rest}
    >
      {children}
      <motion.i className="h3-shade" style={{ opacity: shade }} aria-hidden="true" />
    </motion.div>
  );
});

/* ---------- arrivals ---------- */

function screenH(): number {
  return typeof document === "undefined" ? 800 : document.documentElement.clientHeight || window.innerHeight || 800;
}
function screenW(): number {
  return typeof document === "undefined" ? 1200 : document.documentElement.clientWidth || window.innerWidth || 1200;
}
function pageTop(el: HTMLElement): number {
  let y = 0;
  let n: HTMLElement | null = el;
  while (n) {
    y += n.offsetTop;
    n = n.offsetParent as HTMLElement | null;
  }
  return y;
}

/** A closed, wobbly ink blot as an SVG path, `r` = mean radius in px. */
function blot(cx: number, cy: number, r: number, t: number): string {
  if (r <= 0.5) return "M0 0Z";
  const n = 40;
  const pts: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const wob = 0.07 * Math.sin(3 * a + 1.3 + t * 2) + 0.05 * Math.sin(5 * a + 0.7 - t * 3) + 0.03 * Math.sin(11 * a + 2.1) + 0.02 * Math.sin(17 * a + t * 5);
    const rr = r * (1 + wob);
    pts.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]);
  }
  const mid = (p: [number, number], q: [number, number]) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  const m0 = mid(pts[n - 1], pts[0]);
  let d = `M${m0[0].toFixed(1)} ${m0[1].toFixed(1)}`;
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    const m = mid(p, pts[(i + 1) % n]);
    d += `Q${p[0].toFixed(1)} ${p[1].toFixed(1)} ${m[0].toFixed(1)} ${m[1].toFixed(1)}`;
  }
  return `${d}Z`;
}

/** Ink spreading from the phone. One small SVG path is redrawn; nothing else repaints. */
function InkCover({ e }: { e: MotionValue<number> }) {
  const d = useTransform(e, (v) => {
    if (v <= 0 || v >= 1) return "M0 0Z";
    const w = screenW();
    const h = screenH();
    const cx = w * 0.72;
    const cy = h * 0.56;
    const far = Math.hypot(Math.max(cx, w - cx), Math.max(cy, h - cy)) * 1.2;
    return blot(cx, cy, far * ease(clamp((v - 0.02) / (COVERED - 0.02))), v);
  });
  const visibility = useTransform(e, (v) => (v <= 0 || v >= 1 ? "hidden" : "visible"));
  return (
    <motion.div className="h3-cover is-ink" style={{ visibility }} aria-hidden="true">
      <svg width="100%" height="100%">
        <motion.path d={d} />
      </svg>
    </motion.div>
  );
}

const SLATS = 10;
const LAG = 0.035;
function Slat({ e, i }: { e: MotionValue<number>; i: number }) {
  const scaleX = useTransform(e, (v) => ease(clamp((v - i * LAG) / (COVERED - (SLATS - 1) * LAG))));
  return <motion.i style={{ scaleX }} />;
}
/** Ten slats that close one after another, left to right (transform only). */
function BlindsCover({ e }: { e: MotionValue<number> }) {
  const visibility = useTransform(e, (v) => (v <= 0 || v >= 1 ? "hidden" : "visible"));
  return (
    <motion.div className="h3-cover is-blinds" style={{ visibility }} aria-hidden="true">
      {Array.from({ length: SLATS }, (_, i) => <Slat key={i} e={e} i={i} />)}
    </motion.div>
  );
}

/** For a section that is not pinned itself: hold its top on screen while it arrives. */
function Hold({ e, enter, children }: { e: MotionValue<number>; enter: Enter; children: ReactNode }) {
  const transform = useTransform(e, (v) => {
    if (v >= 1) return "none";
    if (enter === "under") return `scale(${(1.08 - 0.08 * easeOut(v)).toFixed(4)})`;
    if (enter === "pan") return `translate3d(${((1 - ease(v)) * 100).toFixed(3)}vw, 0, 0)`;
    return "none";
  });
  const opacity = useTransform(e, (v) => ((enter === "ink" || enter === "blinds") && v < 1 ? clamp((v - COVERED) / (0.95 - COVERED)) : 1));
  const shade = useTransform(e, (v) => (enter === "under" && v < 1 ? 0.5 * (1 - easeOut(v)) : 0));
  return (
    <>
      <motion.div className="h3-hold" style={{ transform, opacity }}>
        {children}
        <motion.i className="h3-enter-shade" style={{ opacity: shade }} aria-hidden="true" />
      </motion.div>
      <div className="h3-hold-space" aria-hidden="true" />
    </>
  );
}

function useBelow(width?: number): boolean {
  const [below, setBelow] = useState(false);
  useEffect(() => {
    if (!width) return;
    let mq: MediaQueryList;
    try {
      mq = window.matchMedia(`(max-width: ${width - 1}px)`);
    } catch {
      return;
    }
    const on = () => setBelow(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [width]);
  return below;
}

type SceneProps = {
  children: ReactNode;
  className?: string;
  enter: Enter;
  /** stacking order against its neighbours ("under" sits below the page before it) */
  z: number;
  /** the page before is pinned (true) or simply scrolls away (false) */
  afterPinned?: boolean;
  /** the content is not a pinned stage: hold it with a sticky wrapper */
  hold?: boolean;
  /** below this width, hold even if the content is a stage (it stops pinning there) */
  holdBelow?: number;
  /** below this width there is no arrival at all */
  flatBelow?: number;
};

/**
 * A page that arrives over (or under) the page before it. It starts early so
 * the two overlap for one screen-height; during that screen it is held at the
 * top by sticky positioning while its enter plays.
 */
export function Scene({ children, className, enter, z, afterPinned = true, hold = false, holdBelow, flatBelow }: SceneProps) {
  const ref = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion() ?? false;
  const flat = useBelow(flatBelow);
  const narrow = useBelow(holdBelow);
  const plain = reduce || flat;
  const held = !plain && (hold || narrow);
  const scrollY = usePageScroll();
  const top = useRef(0);
  const vh = useRef(800);

  useEffect(() => {
    const el = ref.current;
    if (!el || plain) return;
    const measure = () => {
      top.current = pageTop(el);
      vh.current = screenH();
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(document.body);
    window.addEventListener("resize", measure);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [plain]);

  const e = useTransform(scrollY, (y) => (plain ? 1 : clamp((y - top.current) / vh.current)));
  const ctx = plain ? null : { e, enter };

  return (
    <div
      ref={ref}
      className={`h3-scene is-${enter}${plain ? " is-plain" : afterPinned ? " is-overlap2" : " is-overlap1"}${held ? " is-held" : ""} ${className ?? ""}`}
      style={{ zIndex: z }}
      data-arrive={plain ? undefined : enter}
    >
      {!plain && enter === "ink" && <InkCover e={e} />}
      {!plain && enter === "blinds" && <BlindsCover e={e} />}
      <ArriveCtx.Provider value={held ? null : ctx}>
        {held ? (
          <Hold e={e} enter={enter}>
            {children}
          </Hold>
        ) : (
          children
        )}
      </ArriveCtx.Provider>
    </div>
  );
}
