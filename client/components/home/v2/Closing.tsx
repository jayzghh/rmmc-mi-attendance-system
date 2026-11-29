import { motion, useScroll, useTransform } from "framer-motion";
import { useRef, type MouseEvent } from "react";
import { Link } from "react-router-dom";
import { PaperLink } from "./PaperLink";
import { BlurIn } from "./motion";
import { ASSET } from "./useStage";

/* RMMC-MI campus photo, the same image the sign-in page uses. */
const CAMPUS =
  "https://cdn.builder.io/api/v1/image/assets%2Fc31cf18df1f543eebfa0d17130f8be9b%2F6198a053a4aa42efa3425595530b68b4?format=webp&width=1600&height=1200";

/* Closing: the campus, two students pointing at the way in, then the footer. */
export default function Closing() {
  const ref = useRef<HTMLElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start end", "end end"] });
  const titleY = useTransform(scrollYProgress, [0, 1], ["18vh", "0vh"]);
  const sealR = useTransform(scrollYProgress, [0, 1], [-90, 0]);
  const pairY = useTransform(scrollYProgress, [0, 1], ["12%", "0%"]);
  const campusS = useTransform(scrollYProgress, [0, 1], [1.18, 1]);
  const campusY = useTransform(scrollYProgress, [0, 1], ["-6%", "0%"]);
  // the campus opens like a window: the paper mat around the photo slides away
  const open = useTransform(scrollYProgress, (v) => {
    const k = Math.min(1, v / 0.7);
    return 1 - Math.pow(1 - k, 3);
  });
  const matT = useTransform(open, (k) => `translate3d(0, ${-k * 101}%, 0)`);
  const matB = useTransform(open, (k) => `translate3d(0, ${k * 101}%, 0)`);
  const matL = useTransform(open, (k) => `translate3d(${-k * 101}%, 0, 0)`);
  const matR = useTransform(open, (k) => `translate3d(${k * 101}%, 0, 0)`);
  const btn = useRef<HTMLAnchorElement>(null);

  const magnet = (e: MouseEvent) => {
    const el = btn.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const dx = e.clientX - (r.left + r.width / 2);
    const dy = e.clientY - (r.top + r.height / 2);
    el.style.transform = `translate(${dx * 0.18}px, ${dy * 0.28}px)`;
  };
  const release = () => {
    if (btn.current) btn.current.style.transform = "";
  };

  return (
    <>
      <section ref={ref} className="h2-close h3-sheet">
        <div className="h3-campus" aria-hidden="true">
          <motion.img src={CAMPUS} alt="" style={{ scale: campusS, y: campusY }} />
          <motion.i className="h3-mat is-t" style={{ transform: matT }} />
          <motion.i className="h3-mat is-b" style={{ transform: matB }} />
          <motion.i className="h3-mat is-l" style={{ transform: matL }} />
          <motion.i className="h3-mat is-r" style={{ transform: matR }} />
        </div>
        <motion.img className="h2-close-seal" src={ASSET.seal} alt="" aria-hidden="true" style={{ rotate: sealR }} />
        <motion.img className="h3-close-pair" src={ASSET.pair} alt="Two RMMC-MI students; one points toward the sign-in button" style={{ y: pairY }} />
        <motion.div className="h2-close-copy" style={{ y: titleY }}>
          <p className="h3-kicker"><b className="h3-kn">07</b>RMMC-MI · Information Technology</p>
          <h2 className="h2-close-title h2-mb"><BlurIn text="Your next roll call" /><br /><BlurIn as="em" text="starts here." delay={0.35} /></h2>
          <div className="h2-close-cta" onMouseMove={magnet} onMouseLeave={release}>
            <PaperLink ref={btn} to="/login" className="h3-btn h3-btn-xl" data-cursor-label="Go">
              Sign in <span aria-hidden="true">→</span>
            </PaperLink>
            <PaperLink to="/register" className="h3-link">Create an account</PaperLink>
          </div>
        </motion.div>
      </section>
      <footer className="h2-foot">
        <div className="h2-foot-brand">
          <img src={ASSET.seal} alt="" />
          <div>
            <b>Ramon Magsaysay Memorial Colleges – MI</b>
            <small>Faculty and Administrative Student Attendance Monitoring and Analytics System</small>
          </div>
        </div>
        <nav aria-label="Footer">
          <a href="#roll-call">Roll call</a>
          <a href="#rule">Absence limit</a>
          <a href="#roles">Who uses it</a>
          <a href="#reports">Reports</a>
          <Link to="/login">Sign in</Link>
        </nav>
        <small className="h2-foot-copy">© {new Date().getFullYear()} RMMC-MI</small>
      </footer>
    </>
  );
}
