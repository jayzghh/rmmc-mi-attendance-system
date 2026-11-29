import { motion, useMotionValue, useSpring, useTransform } from "framer-motion";
import { useRef, useState, type MouseEvent } from "react";
import { PaperLink } from "./PaperLink";
import LiveAerial from "./LiveAerial";
import LivePhoto from "./LivePhoto";
import { Pin } from "./Pin";
import { ASSET, useCoarsePointer, useDepth, useFrameTop, useStage } from "./useStage";

/*
 * Hero: one message over the campus. An aerial photo of RMMC-MI fills the
 * page and plays like drone footage (LiveAerial: a slow orbit, drifting cloud
 * shadows, wind in the trees; a button pauses it), washed with paper on the
 * left so the title reads cleanly; the two
 * students stand in front (a live photo that turns a little with the
 * pointer). Everything sits at its own depth: the campus moves least, the
 * students more, the words most, with the pointer and on the way out.
 * Nothing else on the page: the campus is the picture.
 *
 * The students sit in a square frame that matches the sign-in page's photo
 * exactly, so they can walk across to it when you sign in (see PaperLink).
 */
const PAUSE_KEY = "rmmc-home-campus-paused";

/** A visitor who paused the moving campus keeps it paused on the next visit. */
function readPaused(): boolean {
  try {
    return window.localStorage.getItem(PAUSE_KEY) === "1";
  } catch {
    return false;
  }
}

export default function Hero({ ready }: { ready: boolean }) {
  const ref = useRef<HTMLElement>(null);
  const { p, cover, still } = useStage(ref, 0);
  const coarse = useCoarsePointer();
  const [paused, setPaused] = useState(readPaused);
  const togglePaused = () => {
    const next = !paused;
    setPaused(next);
    try {
      window.localStorage.setItem(PAUSE_KEY, next ? "1" : "0");
    } catch {
      /* storage blocked: the choice lasts until the page is closed */
    }
  };

  const mx = useMotionValue(0);
  const my = useMotionValue(0);
  const sx = useSpring(mx, { stiffness: 60, damping: 18 });
  const sy = useSpring(my, { stiffness: 60, damping: 18 });
  const onMove = (e: MouseEvent) => {
    if (coarse || still) return;
    const r = e.currentTarget.getBoundingClientRect();
    mx.set((e.clientX - r.left) / r.width - 0.5);
    my.set((e.clientY - r.top) / r.height - 0.5);
  };

  // parallax on the way out: the closer a layer, the faster it leaves
  const t = useFrameTop(ref);
  const dCopy = useDepth(t, 1.3, { phase: "out" });
  // the students' photo ends at the waist: they never rise above the bottom
  // edge of the page (they lag a little and sink behind it instead)
  const dDuo = useDepth(t, 0.9, { phase: "out" });
  const dBg = useDepth(t, 0.7, { phase: "out" });
  const vh = () => (typeof window === "undefined" ? 8 : window.innerHeight / 100);
  const copyY = useTransform([p, dCopy], ([v, d]: number[]) => -5 * v * vh() + d);
  const duoY = dDuo;

  const mDuoX = useTransform(sx, (v) => v * 14);
  // the campus is the farthest layer: it drifts a little against the pointer
  // and leans in slowly while the page is pinned
  const bgX = useTransform(sx, (v) => v * -12);
  const bgY = useTransform([sy, dBg], ([v, d]: number[]) => v * -8 + d);
  const bgScale = useTransform(p, [0, 1], [1, 1.05]);

  return (
    <section ref={ref} id="intro" className={`h2-hero${still ? " is-still" : ""}${ready ? " is-ready" : ""}`}>
      <Pin cover={cover} className="h2-hero-pin h3-hero-photo" onMouseMove={onMove}>
        <div className="h3-hero-bg" aria-hidden="true">
          <motion.div className="h3-aerial-move" style={{ x: bgX, y: bgY, scale: bgScale }}>
            <LiveAerial
              src={ASSET.aerial}
              srcSet={`${ASSET.aerialSmall} 1200w, ${ASSET.aerial} 2048w`}
              depth={ASSET.aerialDepth}
              mx={sx}
              my={sy}
              p={p}
              still={still || paused}
            />
          </motion.div>
        </div>
        <div className="h3-hero-wash" aria-hidden="true" />
        <div className="h3-hero-veil" aria-hidden="true" />
        <motion.div className="h3-duo" style={{ y: duoY }}>
          <motion.div className="h3-duo-media" style={{ x: mDuoX }}>
            <div className="h3-duo-frame">
              <LivePhoto src={ASSET.duo} depth={ASSET.duoDepth} alt="Two RMMC-MI students in uniform, one holding a laptop" mx={sx} my={sy} p={p} ready={ready} still={still} printless />
            </div>
          </motion.div>
        </motion.div>

        <motion.div className="h2-hero-copy" style={{ y: copyY }}>
          <p className="h3-kicker"><b className="h3-kn">01</b>RMMC-MI · Faculty &amp; Administrative Student Attendance</p>
          <h1 className="h3-title">
            <span className="h2-line"><span className="h3-cap">Attendance</span></span>
            <span className="h2-line"><span className="h3-serif">you can <i>actually</i></span></span>
            <span className="h2-line"><span className="h3-cap">find.</span></span>
          </h1>
          <p className="h2-hero-lede">
            No more opening Excel files and paper sheets one by one. Every class, every date and every absence of RMMC-MI students, kept in one place.
          </p>
          <div className="h2-hero-cta">
            <PaperLink to="/login" className="h3-btn" data-cursor-label="Go">Sign in <span aria-hidden="true">→</span></PaperLink>
            <a href="#old-way" className="h3-link">See how it works</a>
          </div>
        </motion.div>

        <div className="h2-scrollcue" aria-hidden="true"><span className="h2-scrollcue-line"><i /></span>Scroll</div>
        {!still && (
          <button type="button" className="h3-aerial-toggle" onClick={togglePaused} aria-pressed={paused}>
            <span className={`h3-aerial-glyph${paused ? " is-paused" : ""}`} aria-hidden="true"><i /><i /></span>
            <span className="h3-aerial-label">{paused ? "Play background" : "Pause background"}</span>
          </button>
        )}
      </Pin>
    </section>
  );
}
