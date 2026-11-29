import { motion, useMotionValueEvent, useTransform } from "framer-motion";
import { useRef, useState } from "react";
import { BlurIn } from "./motion";
import { Pin } from "./Pin";
import { useDepth, useFrameTop, useStage } from "./useStage";

/*
 * The real Take Attendance screen (same layout, colours and wording as the
 * instructor page), shown in a browser window. As you scroll, students are
 * ticked present one by one (the row turns blue), one is marked Late, one is
 * left unticked, then Save: the unticked student is saved as Absent.
 * Names are made up; the counting rule is the system's own.
 */
type Mark = "P" | "L" | null;
type Row = { id: string; n: string; m: Mark; before: number };
const HELD = 5; // class days already saved this term
const ROWS: Row[] = [
  { id: "24-211-001", n: "Aquino, Mark Joseph", m: "P", before: 5 },
  { id: "24-211-002", n: "Bautista, Kristine Mae", m: "P", before: 4 },
  { id: "24-211-003", n: "Castillo, John Paul", m: "L", before: 5 },
  { id: "24-211-004", n: "Dela Cruz, Angelica", m: null, before: 2 },
  { id: "24-211-005", n: "Esguerra, Ralph Vincent", m: "P", before: 5 },
  { id: "24-211-006", n: "Fernandez, Jasmine", m: "P", before: 4 },
  { id: "24-211-007", n: "Gonzales, Kevin", m: "P", before: 5 },
  { id: "24-211-008", n: "Ignacio, Princess Joy", m: "P", before: 3 },
];
const START = 0.28;
const STEP = 0.058;
const SAVE_AT = 0.82;

const NOTES = [
  { t: "Open the class. Today's date is already set.", s: "Your classes are already there. You claim each one once, with the assignment code from your department head." },
  { t: "Tick everyone who is here.", s: "A ticked row turns blue. Came in late? Pick Late; it still counts as attended." },
  { t: "Each student's numbers update as you tick.", s: "Attended and Attendance % = (Present + Late) ÷ class days held." },
  { t: "Save. Anyone not ticked is saved as Absent.", s: "No class today? Mark it as no class, and the day isn't counted against anyone." },
];

const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 1000) / 10}%` : "—");

export default function RollCall() {
  const ref = useRef<HTMLElement>(null);
  const { p, cover, still } = useStage(ref, 1, { lead: true });
  // parallax on the way out: the phone runs ahead of the page, the text a little
  const t = useFrameTop(ref);
  const copyY = useDepth(t, 1.22, { phase: "out" });
  const phoneY = useDepth(t, 1.6, { phase: "out" });
  // re-render only when the roll call itself changes (not on every scrolled pixel)
  const stepOf = (x: number) => (x < START ? 0 : x >= SAVE_AT ? 100 : Math.floor((x - START) / STEP) + 1) + (x >= SAVE_AT - 0.04 ? 1000 : 0);
  const [v, setV] = useState(still ? 1 : 0);
  const lastStep = useRef(stepOf(still ? 1 : 0));
  useMotionValueEvent(p, "change", (x) => {
    const k = stepOf(x);
    if (k !== lastStep.current) {
      lastStep.current = k;
      setV(x);
    }
  });
  const prog = still ? 1 : v;

  // A screen settling onto the desk: small tilt, no spin.
  const rotX = useTransform(p, [0, 0.26], [16, 2]);
  const rotY = useTransform(p, [0.26, 1], [-5, 3]);
  const scale = useTransform(p, [0, 0.26], [0.9, 1]);
  const y = useTransform(p, [0, 0.26], ["10vh", "0vh"]);
  const shadow = useTransform(p, [0, 0.26], [0.2, 0.6]);

  const shown = Math.max(0, Math.min(ROWS.length, Math.floor((prog - START) / STEP) + 1));
  const saved = prog >= SAVE_AT;
  const saving = !saved && prog >= SAVE_AT - 0.04;
  const marks: Mark[] = ROWS.map((r, i) => (i < shown ? r.m : null));
  const marked = marks.filter(Boolean);
  const note = prog < START ? 0 : prog < START + STEP * 3 ? 1 : prog < SAVE_AT - 0.04 ? 2 : 3;

  return (
    <section ref={ref} id="roll-call" className={`h2-stage h2-roll${still ? " is-still" : " h3-lead"}`} data-rail="Roll call">
      <Pin cover={cover} className="h3-ink-page">
        <motion.div className="h2-roll-copy" style={{ y: copyY }}>
          <p className="h3-kicker"><b className="h3-kn">03</b>For instructors</p>
          <h2 className="h2-h2 h2-mb"><BlurIn text="Roll call" /> <BlurIn as="em" text="in one minute." delay={0.25} /></h2>
          <ol className="h2-roll-notes">
            {NOTES.map((n, i) => (
              <li key={n.t} className={i === note ? "is-on" : i < note ? "is-past" : ""}>
                <b>{n.t}</b>
                <span>{n.s}</span>
              </li>
            ))}
          </ol>
        </motion.div>

        <motion.div className="h2-roll-scene" aria-hidden="true" style={{ y: phoneY }}>
          <motion.div className="h5-window-shadow" style={{ opacity: shadow }} />
          <motion.div className="h5-window" style={{ rotateX: rotX, rotateY: rotY, scale, y }}>
            <div className="h5-chrome">
              <span className="h5-dots"><i /><i /><i /></span>
              <span className="h5-url">
                <svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true"><path d="M4.5 7V5a3.5 3.5 0 0 1 7 0v2" fill="none" stroke="currentColor" strokeWidth="1.6" /><rect x="3" y="7" width="10" height="7" rx="1.6" fill="currentColor" /></svg>
                faculty-depthub.netlify.app<span>/instructor/attendance</span>
              </span>
            </div>
            <div className="h5-app">
              <div className="h5-class">
                <div className="h5-class-top">
                  <span className="h5-link">⇆ Change class</span>
                  <span className="h5-term">1st Semester, 2026–2027 <em>2nd Year, Set A</em></span>
                </div>
                <div className="h5-class-main">
                  <span className="h5-mark">IT</span>
                  <div className="h5-class-text">
                    <p><b>IT 211</b> <em>CN-2041</em></p>
                    <h3>Web Systems</h3>
                    <p className="h5-meta">
                      <span className="h5-week">{["M", "T", "W", "Th", "F", "S"].map((d) => <i key={d} className={d === "M" ? "is-on" : ""}>{d}</i>)}</span>
                      <span className="h5-nw">1:00 PM – 3:00 PM</span><span className="h5-sep" /><span className="h5-nw h5-opt">RM 304</span><span className="h5-sep h5-opt" /><span className="h5-nw h5-opt">{ROWS.length} students</span>
                    </p>
                  </div>
                  <div className="h5-leaf"><b>November 2026</b><strong>16</strong><span>Today</span></div>
                </div>
              </div>
              <div className="h5-bar">
                <span className="h5-held"><strong>{saved ? HELD + 1 : HELD}</strong><span><b>classes held</b><small>{saved ? "Saved so far this term" : marked.length ? "Includes today, not saved yet" : "Saved so far this term"}</small></span></span>
                <span className="h5-btns">
                  <span className="h5-btn">Mark as no class</span>
                  <span className={`h5-btn is-primary${saving ? " is-busy" : ""}`}>{saving ? "Saving…" : "Save attendance"}</span>
                </span>
              </div>
              <div className="h5-tools">
                <span className="h5-search">Find a student</span>
                <span className="h5-btn">Mark all present</span>
                <span className="h5-quiet">Clear marks</span>
              </div>
              <table className="h5-table">
                <thead>
                  <tr><th>#</th><th>Student ID</th><th>Student name</th><th>Attended</th><th>Attendance %</th><th>Present</th><th>Status</th></tr>
                </thead>
                <tbody>
                  {ROWS.map((r, i) => {
                    const m = marks[i];
                    const counted = m || saved;
                    const held = HELD + (counted ? 1 : 0);
                    const attended = r.before + (m ? 1 : 0);
                    return (
                      <tr key={r.id} className={m ? "is-present" : ""}>
                        <td>{i + 1}</td>
                        <td>{r.id}</td>
                        <td><b>{r.n}</b></td>
                        <td>{attended} of {held}</td>
                        <td><b>{pct(attended, held)}</b></td>
                        <td><span className={`h5-check${m ? " is-on" : ""}`} /></td>
                        <td><span className="h5-select">{m === "L" ? "Late" : "—"}</span></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <div className={`h5-toast${saved ? " is-on" : ""}`}>
                <b>Attendance saved</b>
                <span>IT 211 on Nov 16. {ROWS.filter((r, i) => !marks[i]).length} not ticked, saved as Absent. Your department head can see it now.</span>
              </div>
            </div>
          </motion.div>
        </motion.div>
      </Pin>
    </section>
  );
}
