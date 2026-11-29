import { useEffect, useState } from "react";
import { motion, useScroll, useSpring } from "framer-motion";
import { Link } from "react-router-dom";
import { vt } from "@/lib/view-transition";
import { PaperLink, usePaperGlide } from "@/components/home/v2/PaperLink";
import Hero from "@/components/home/v2/Hero";
import OldWay from "@/components/home/v2/OldWay";
import RollCall from "@/components/home/v2/RollCall";
import RuleDemo from "@/components/home/v2/RuleDemo";
import BigWord from "@/components/home/v2/BigWord";
import Roles from "@/components/home/v2/Roles";
import Reports from "@/components/home/v2/Reports";
import Closing from "@/components/home/v2/Closing";
import { ASSET } from "@/components/home/v2/useStage";
import { AnchorScroll, Cursor, Grain, HomeMotion, Marquee } from "@/components/home/v2/motion";
import { InkDefs } from "@/components/home/v2/paper";
import { Scene } from "@/components/home/v2/Pin";
import "@/components/home/v2/home.css";

const LINKS = [
  { id: "old-way", label: "The problem" },
  { id: "roll-call", label: "Roll call" },
  { id: "rule", label: "Absence limit" },
  { id: "roles", label: "Who uses it" },
  { id: "reports", label: "Reports" },
];
const RAIL = [{ id: "intro", label: "Intro" }, ...LINKS];

export default function Index() {
  // No intro: the hero's own entrance plays on the first frame.
  const [ready, setReady] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [active, setActive] = useState("intro");
  const { scrollYProgress } = useScroll();
  const progress = useSpring(scrollYProgress, { stiffness: 120, damping: 30, mass: 0.3 });
  usePaperGlide();

  useEffect(() => {
    const id = requestAnimationFrame(() => setReady(true));
    return () => cancelAnimationFrame(id);
  }, []);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 60);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // which section is in the middle of the screen
  useEffect(() => {
    const els = RAIL.map((r) => document.getElementById(r.id)).filter(Boolean) as HTMLElement[];
    if (!("IntersectionObserver" in window) || els.length === 0) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) setActive(e.target.id);
      },
      { rootMargin: "-50% 0px -50% 0px" },
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);

  return (
    <HomeMotion paused={false}>
    <main className={`h2-home${ready ? " is-ready" : ""}`}>
      <InkDefs />
      <AnchorScroll />
      <Grain />
      <Cursor />
      <a href="#old-way" className="h2-skiplink">Skip to content</a>

      <header className={`h2-nav${scrolled ? " is-scrolled" : ""}`}>
        <Link to="/" className="h2-brand" aria-label="RMMC-MI home">
          <img src={ASSET.seal} alt="" style={vt("rx-seal")} />
          <span>
            <b>RMMC-MI</b>
            <small>Attendance Monitoring</small>
          </span>
        </Link>
        <nav className="h2-links" aria-label="Sections">
          {LINKS.map((l) => (
            <a key={l.id} href={`#${l.id}`} className={active === l.id ? "is-on" : ""} aria-current={active === l.id ? "location" : undefined}>
              {l.label}
            </a>
          ))}
        </nav>
        <div className="h2-nav-end">
          <PaperLink to="/login" className="h2-nav-signin">Sign in</PaperLink>
          <button type="button" className="h2-menu-btn" onClick={() => setMenuOpen((o) => !o)} aria-label="Menu" aria-expanded={menuOpen}>
            {menuOpen ? "Close" : "Menu"}
          </button>
        </div>
        <motion.i className="h2-nav-progress" style={{ scaleX: progress }} aria-hidden="true" />
      </header>

      {menuOpen && (
        <nav className="h2-sheetmenu" aria-label="Menu">
          {LINKS.map((l, i) => (
            <motion.a
              key={l.id}
              href={`#${l.id}`}
              onClick={() => setMenuOpen(false)}
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.04 * i }}
            >
              <span>0{i + 1}</span>
              {l.label}
            </motion.a>
          ))}
          <PaperLink to="/login" className="h3-btn" onClick={() => setMenuOpen(false)}>Sign in <span aria-hidden="true">→</span></PaperLink>
        </nav>
      )}

      <ol className={`h2-rail${scrolled ? " is-shown" : ""}`} aria-label="Page sections">
        {RAIL.map((r, i) => (
          <li key={r.id} className={active === r.id ? "is-on" : ""}>
            <a href={`#${r.id}`} aria-label={r.label}>
              <span className="h2-rail-label">{r.label}</span>
              <span className="h2-rail-n">{String(i + 1).padStart(2, "0")}</span>
            </a>
          </li>
        ))}
      </ol>

      {/* How the pages hand over to each other: see Pin.tsx. */}
      <Hero ready={ready} />
      <OldWay />
      <Scene enter="ink" z={6}><RollCall /></Scene>
      <div className="h3-zone" style={{ zIndex: 7 }}>
        <RuleDemo />
        <Marquee items={["Present", "Late", "Absent", "No class today", "Saved as absent", "Close to the limit", "Reached the limit"]} />
      </div>
      <Scene enter="blinds" z={8} afterPinned={false}><BigWord /></Scene>
      <Scene enter="pan" z={9} holdBelow={960}><Roles /></Scene>
      <div className="h3-zone" style={{ zIndex: 10 }}>
        <Marquee tone="light" items={["Instructor", "Department Head", "Top Admin", "Students", "Information Technology"]} />
        <Reports />
      </div>
      <Closing />
    </main>
    </HomeMotion>
  );
}
