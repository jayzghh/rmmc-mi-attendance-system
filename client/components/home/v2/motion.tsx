import { cancelFrame, frame, motion, useAnimationFrame, useInView, useMotionValue, useReducedMotion, useSpring, useTransform, type MotionValue } from "framer-motion";
import { createContext, Fragment, useContext, useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent, type ReactNode } from "react";
import Lenis from "@/lib/vendor/lenis";

/*
 * Motion system for the home page:
 *  - Lenis smooth scrolling (inertia, same feel on every mouse/trackpad);
 *  - a shared scroll-velocity value (the marquees speed up with it);
 *  - small building blocks: blur-in text, a velocity marquee, a cursor and
 *    film grain.
 */

type Ctx = { lenis: Lenis | null; velocity: MotionValue<number>; scrollY: MotionValue<number> };
const MotionCtx = createContext<Ctx | null>(null);

export function useHomeMotion(): Ctx {
  const ctx = useContext(MotionCtx);
  if (!ctx) throw new Error("useHomeMotion must be used inside <HomeMotion>");
  return ctx;
}

/**
 * The page's scroll position, updated in the same animation frame as the
 * smooth scroll itself. Every scroll-linked move on the home page reads this
 * value, so nothing trails the page by a frame.
 */
export function usePageScroll(): MotionValue<number> {
  return useHomeMotion().scrollY;
}

export function HomeMotion({ children, paused }: { children: ReactNode; paused: boolean }) {
  const reduce = useReducedMotion() ?? false;
  const velocity = useMotionValue(0);
  const scrollY = useMotionValue(typeof window === "undefined" ? 0 : window.scrollY);
  const [lenis, setLenis] = useState<Lenis | null>(null);

  useEffect(() => {
    // calm, weighted scrolling: a wheel notch moves less and settles slowly
    const l = reduce ? null : new Lenis({ lerp: 0.075, wheelMultiplier: 0.72, touchMultiplier: 1, smoothWheel: true });
    setLenis(l);
    let shown = 0;
    // run inside framer-motion's frame loop: scroll first, then every
    // scroll-linked value is rendered in this same frame
    const step = ({ timestamp }: { timestamp: number }) => {
      if (l) {
        l.raf(timestamp);
        const v = Math.max(-60, Math.min(60, l.velocity || 0));
        shown += (v - shown) * 0.18;
        if (Math.abs(shown) < 0.01) shown = 0;
        velocity.set(shown);
      }
      const y = window.scrollY;
      if (y !== scrollY.get()) scrollY.set(y);
    };
    frame.update(step, true);
    return () => {
      cancelFrame(step);
      l?.destroy();
      setLenis(null);
    };
  }, [reduce, velocity, scrollY]);

  useEffect(() => {
    if (!lenis) return;
    if (paused) lenis.stop();
    else lenis.start();
  }, [lenis, paused]);

  const value = useMemo(() => ({ lenis, velocity, scrollY }), [lenis, velocity, scrollY]);
  return <MotionCtx.Provider value={value}>{children}</MotionCtx.Provider>;
}

/** Text that rises in letter by letter when it scrolls into view. */
export function BlurIn({ text, className, delay = 0, as = "span" }: { text: string; className?: string; delay?: number; as?: "span" | "em" }) {
  const ref = useRef<HTMLSpanElement>(null);
  const seen = useInView(ref, { once: true, amount: 0.6 });
  const reduce = useReducedMotion() ?? false;
  const words = text.split(" ");
  let k = 0;
  const Tag = as === "em" ? motion.em : motion.span;
  return (
    <Tag ref={ref} className={`h2-blurin ${className ?? ""}`} aria-label={text}>
      {words.map((w, wi) => (
        <Fragment key={wi}>
        <span className="h2-word" aria-hidden="true">
          {w.split("").map((c) => {
            const i = k++;
            return (
              <motion.span
                key={i}
                className="h2-char"
                initial={reduce ? false : { y: "62%", opacity: 0 }}
                animate={seen || reduce ? { y: "0%", opacity: 1 } : undefined}
                transition={{ duration: 0.9, delay: delay + i * 0.022, ease: [0.22, 1, 0.36, 1] }}
              >
                {c}
              </motion.span>
            );
          })}
        </span>
        {wi < words.length - 1 ? " " : ""}
        </Fragment>
      ))}
    </Tag>
  );
}

/** Endless band of words. Speeds up, flips direction and skews with the scroll. */
export function Marquee({ items, tone = "dark" }: { items: string[]; tone?: "dark" | "light" }) {
  const { velocity } = useHomeMotion();
  const reduce = useReducedMotion() ?? false;
  const x = useMotionValue(0);
  const dir = useRef(-1);
  const skew = useTransform(velocity, [-40, 0, 40], [2.5, 0, -2.5]);
  const smoothSkew = useSpring(skew, { stiffness: 220, damping: 30 });
  useAnimationFrame((_, delta) => {
    if (reduce) return;
    const v = velocity.get();
    if (v < -0.5) dir.current = 1;
    else if (v > 0.5) dir.current = -1;
    const speed = 2.2 + Math.min(Math.abs(v), 50) * 0.55; // % per second
    let next = x.get() + dir.current * speed * (delta / 1000);
    if (next <= -50) next += 50;
    if (next > 0) next -= 50;
    x.set(next);
  });
  const xPct = useTransform(x, (v) => `${v}%`);
  const row = [...items, ...items];
  return (
    <div className={`h2-marquee is-${tone}`} aria-hidden="true">
      <motion.div className="h2-marquee-track" style={{ x: xPct, skewX: smoothSkew }}>
        {[0, 1].map((n) => (
          <div key={n} className="h2-marquee-set">
            {row.map((t, i) => (
              <span key={`${n}-${i}`} className={i % 2 ? "is-out" : ""}>
                {t}
                <i />
              </span>
            ))}
          </div>
        ))}
      </motion.div>
    </div>
  );
}

/** Dot + trailing ring cursor for mouse users. Grows over anything clickable. */
export function Cursor() {
  const [on, setOn] = useState(false);
  const [hover, setHover] = useState<"" | "link" | "text">("");
  const [label, setLabel] = useState("");
  const x = useMotionValue(-100);
  const y = useMotionValue(-100);
  const rx = useSpring(x, { stiffness: 260, damping: 26, mass: 0.6 });
  const ry = useSpring(y, { stiffness: 260, damping: 26, mass: 0.6 });

  useEffect(() => {
    let fine = false;
    try {
      fine = window.matchMedia("(pointer: fine)").matches && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    } catch {
      fine = false;
    }
    if (!fine) return;
    setOn(true);
    document.documentElement.classList.add("h2-has-cursor");
    const move = (e: PointerEvent) => {
      x.set(e.clientX);
      y.set(e.clientY);
      const el = (e.target as HTMLElement | null)?.closest?.("a, button, [data-cursor]") as HTMLElement | null;
      if (!el) {
        setHover("");
        setLabel("");
        return;
      }
      setHover(el.dataset.cursor === "text" ? "text" : "link");
      setLabel(el.dataset.cursorLabel ?? "");
    };
    const leave = () => {
      x.set(-100);
      y.set(-100);
    };
    window.addEventListener("pointermove", move, { passive: true });
    document.addEventListener("pointerleave", leave);
    return () => {
      window.removeEventListener("pointermove", move);
      document.removeEventListener("pointerleave", leave);
      document.documentElement.classList.remove("h2-has-cursor");
    };
  }, [x, y]);

  if (!on) return null;
  return (
    <>
      <motion.div className="h2-cursor-dot" style={{ x, y }} aria-hidden="true" />
      <motion.div className={`h2-cursor-ring${hover ? ` is-${hover}` : ""}${label ? " has-label" : ""}`} style={{ x: rx, y: ry }} aria-hidden="true">
        {label && <span>{label}</span>}
      </motion.div>
    </>
  );
}

/** Very light animated film grain over the whole page. */
/**
 * Section links (nav, rail, footer): smooth-scroll to where the page has
 * fully arrived, one screen after its top when it arrives over the page
 * before it (see Scene in Pin.tsx).
 */
export function AnchorScroll() {
  const { lenis } = useHomeMotion();
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.("a[href^='#']") as HTMLAnchorElement | null;
      if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
      const id = a.getAttribute("href")?.slice(1);
      const el = id ? document.getElementById(id) : null;
      if (!el) return;
      e.preventDefault();
      let y = 0;
      for (let n: HTMLElement | null = el; n; n = n.offsetParent as HTMLElement | null) y += n.offsetTop;
      if (el.closest(".h3-scene[data-arrive]")) y += document.documentElement.clientHeight;
      if (lenis) lenis.scrollTo(y, { duration: 1.4 });
      else window.scrollTo({ top: y, behavior: "smooth" });
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, [lenis]);
  return null;
}

export function Grain() {
  return <div className="h2-grain" aria-hidden="true" />;
}

/** Card that tilts in 3D toward the pointer, with a soft moving glare. */
export function Tilt({ children, className, max = 7 }: { children: ReactNode; className?: string; max?: number }) {
  const reduce = useReducedMotion() ?? false;
  const rx = useMotionValue(0);
  const ry = useMotionValue(0);
  const srx = useSpring(rx, { stiffness: 160, damping: 18 });
  const sry = useSpring(ry, { stiffness: 160, damping: 18 });
  const gx = useMotionValue(50);
  const gy = useMotionValue(0);
  const glare = useTransform([gx, gy], ([x, y]) => `radial-gradient(420px circle at ${x}% ${y}%, rgba(255,255,255,.55), transparent 55%)`);
  const onMove = (e: RPointerEvent<HTMLDivElement>) => {
    if (reduce || e.pointerType !== "mouse") return;
    const r = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width;
    const py = (e.clientY - r.top) / r.height;
    ry.set((px - 0.5) * max * 2);
    rx.set((0.5 - py) * max * 2);
    gx.set(px * 100);
    gy.set(py * 100);
  };
  const reset = () => {
    rx.set(0);
    ry.set(0);
  };
  return (
    <div className="h2-tilt-wrap" onPointerMove={onMove} onPointerLeave={reset}>
      <motion.div className={`h2-tilt ${className ?? ""}`} style={{ rotateX: srx, rotateY: sry }}>
        {children}
        <motion.i className="h2-tilt-glare" style={{ background: glare }} aria-hidden="true" />
      </motion.div>
    </div>
  );
}
