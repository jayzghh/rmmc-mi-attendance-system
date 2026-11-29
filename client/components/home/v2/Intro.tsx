import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ASSET } from "./useStage";

/*
 * Opening: a cloth-bound class record lies on the desk. Its cover opens,
 * the first page is headed "Attendance" in pen, and the camera moves into
 * that page, which becomes the home page's sheet. Plays once per page load,
 * can be skipped (click, Esc, Enter, Space), never plays with reduced motion.
 */
let playedThisLoad = false;

export function shouldSkipIntro(): boolean {
  try {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return true;
  } catch {
    return true;
  }
  return playedThisLoad;
}

type Phase = "lay" | "open" | "dive" | "out";
// ms from mount
const AT = { open: 650, dive: 1900, ready: 2150, out: 2500, done: 3050 };

export default function Intro({ onExit, onDone }: { onExit: () => void; onDone: () => void }) {
  const [phase, setPhase] = useState<Phase>("lay");
  const book = useRef<HTMLDivElement>(null);
  const timers = useRef<number[]>([]);
  const exited = useRef(false);

  // how much to scale the book so its page fills the screen
  useLayoutEffect(() => {
    const el = book.current;
    if (!el) return;
    const k = Math.max(window.innerWidth / el.offsetWidth, window.innerHeight / el.offsetHeight) * 1.08;
    el.style.setProperty("--dive", k.toFixed(3));
  }, []);

  const exit = () => {
    if (exited.current) return;
    exited.current = true;
    onExit();
  };
  const skip = () => {
    timers.current.forEach((t) => window.clearTimeout(t));
    exit();
    setPhase("out");
    timers.current = [window.setTimeout(onDone, 500)];
  };

  useEffect(() => {
    playedThisLoad = true;
    const at = (ms: number, fn: () => void) => timers.current.push(window.setTimeout(fn, ms));
    at(AT.open, () => setPhase("open"));
    at(AT.dive, () => setPhase("dive"));
    at(AT.ready, exit);
    at(AT.out, () => setPhase("out"));
    at(AT.done, onDone);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" || e.key === "Enter" || e.key === " ") skip();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      timers.current.forEach((t) => window.clearTimeout(t));
      window.removeEventListener("keydown", onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className={`h4-intro is-${phase}`} onClick={skip} role="presentation">
      <div className="h4-desk" aria-hidden="true" />
      <div className="h4-cam" ref={book} aria-hidden="true">
      <div className="h4-book">
        <div className="h4-shadow" />
        <div className="h4-edges" />
        <div className="h4-page">
          <p className="h4-page-form">Class record · Form 7 · RMMC-MI · BSIT</p>
          <p className="h4-page-hand">Attendance</p>
          <svg className="h4-page-line" viewBox="0 0 300 20" preserveAspectRatio="none">
            <path d="M4 12 C 60 6, 120 16, 180 10 S 270 8, 296 11" pathLength={1} />
          </svg>
          <p className="h4-page-class">IT 211 · BSIT 2 · Set A</p>
        </div>
        <div className="h4-cover">
          <div className="h4-cover-front">
            <span className="h4-cover-band" />
            <img className="h4-cover-seal" src={ASSET.seal} alt="" />
            <p className="h4-cover-title">Class<br />Record</p>
            <p className="h4-cover-school">RMMC-MI · Information Technology</p>
            <p className="h4-cover-label"><span>IT 211 · BSIT 2</span></p>
          </div>
          <div className="h4-cover-inside" />
        </div>
      </div>
      </div>
      <button type="button" className="h4-skip" onClick={(e) => { e.stopPropagation(); skip(); }}>
        Skip intro
      </button>
    </div>
  );
}
