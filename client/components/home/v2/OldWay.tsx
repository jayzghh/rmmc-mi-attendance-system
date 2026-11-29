import { motion, useTransform, type MotionValue } from "framer-motion";
import { Fragment, useRef } from "react";
import { BinderClip, Stamp } from "./paper";
import { Pin } from "./Pin";
import { useDepth, useFrameTop, useStage } from "./useStage";

/*
 * The problem, told with scroll: Excel files and paper sheets are scattered
 * across the screen, one sheet gets lost, then everything is pulled into one
 * neat stack, clipped together and stamped ONE RECORD.
 */
type Sheet = { kind: "xlsx" | "note" | "form"; name: string; x: number; y: number; r: number; lost?: boolean; seed: number; dates: string[] };

// File names and pages the way teachers really keep them. All names are made up.
const SHEETS: Sheet[] = [
  { kind: "xlsx", name: "IT 211 Set A.xlsx", x: -34, y: -24, r: -9, seed: 1, dates: ["8/18", "8/20", "8/25", "8/27", "9/1"] },
  { kind: "note", name: "IT 211 – Sept", x: 30, y: -27, r: 7, seed: 2, dates: [] },
  { kind: "xlsx", name: "BSIT 1-B (copy).xlsx", x: -38, y: 20, r: 6, seed: 3, dates: ["8/19", "8/21", "8/26", "8/28", "9/2"] },
  { kind: "note", name: "Sept 12", x: 6, y: 30, r: -4, lost: true, seed: 4, dates: [] },
  { kind: "xlsx", name: "IT 105 Lab FINAL (2).xlsx", x: 36, y: 18, r: -8, seed: 5, dates: ["9/3", "9/5", "9/10", "9/12", "9/17"] },
  { kind: "form", name: "IT 105", x: -8, y: -32, r: 3, seed: 6, dates: ["9/3", "9/5", "9/10", "9/12"] },
  { kind: "xlsx", name: "Attendance 2025.xlsx", x: 18, y: 2, r: 11, seed: 7, dates: ["1/13", "1/15", "1/20", "1/22", "1/27"] },
];

const NAMES = ["Aquino, M.", "Bautista, K.", "Castillo, J.", "Dela Cruz, A.", "Esguerra, R.", "Fernandez, J.", "Gonzales, K.", "Ignacio, P.", "Javier, S.", "Mercado, E."];
const markOf = (seed: number, row: number, col: number) => {
  const k = (row * 7 + col * 3 + seed * 5) % 13;
  return k === 0 || k === 6 ? "A" : k === 9 ? "L" : "P";
};

/** A spreadsheet window: title bar, formula bar, column letters, row numbers, sheet tabs. */
function SpreadsheetWindow({ s }: { s: Sheet }) {
  const rows = NAMES.slice(s.seed % 3, (s.seed % 3) + 6);
  const sel = { r: 2 + (s.seed % 4), c: 1 + (s.seed % 5) };
  const selVal = sel.r === 0 ? s.dates[sel.c - 1] : markOf(s.seed, sel.r - 1, sel.c - 1);
  return (
    <div className="h5-xl">
      <div className="h5-xl-title">
        <i className="h5-xl-ico" />
        <span className="h5-xl-name">{s.name}</span>
        <span className="h5-xl-ctl">–&nbsp;&nbsp;▢&nbsp;&nbsp;✕</span>
      </div>
      <div className="h5-xl-fx">
        <span className="h5-xl-box">{String.fromCharCode(65 + sel.c)}{sel.r + 1}</span>
        <i>fx</i>
        <span>{s.seed % 2 ? `=COUNTIF(B${sel.r + 1}:F${sel.r + 1},"A")` : selVal}</span>
      </div>
      <div className="h5-xl-grid">
        <span className="is-corner" />
        {["A", "B", "C", "D", "E", "F"].map((c) => <span key={c} className="is-col">{c}</span>)}
        <span className="is-row">1</span>
        <span className="is-h">Name</span>
        {s.dates.map((d) => <span key={d} className="is-h">{d}</span>)}
        {rows.map((n, r) => (
          <Fragment key={n}>
            <span className="is-row">{r + 2}</span>
            <span className="is-name">{n}</span>
            {s.dates.map((d, c) => {
              const m = markOf(s.seed, r, c);
              const on = sel.r === r + 1 && sel.c === c + 1;
              return <span key={`${r}-${d}`} className={`is-${m.toLowerCase()}${on ? " is-sel" : ""}`}>{m}</span>;
            })}
          </Fragment>
        ))}
      </div>
      <div className="h5-xl-tabs"><span className="is-on">Sheet1</span><span>Sheet1 (2)</span><span>Prelim</span><span>+</span></div>
    </div>
  );
}

/** A page torn from a ruled pad: names and marks in ballpoint. */
function NotebookPage({ s }: { s: Sheet }) {
  const names = ["Aquino", "Bautista", "Castillo", "Dela Cruz", "Esguerra", "Fernandez", "Gonzales"];
  return (
    <div className="h5-note">
      <span className="h5-note-holes" aria-hidden="true"><i /><i /><i /></span>
      <p className="h5-note-title">{s.name === "Sept 12" ? "IT 211 · Sept 12" : "IT 211 att. — Sept"}</p>
      <ol>
        {names.map((n, i) => {
          const m = markOf(s.seed, i, 1);
          return (
            <li key={n} className={i === 4 && s.lost ? "is-scratched" : ""}>
              <span>{i + 1}. {n}</span>
              <b className={m === "A" ? "is-a" : ""}>{m === "A" ? "A" : m === "L" ? "late" : "✓"}</b>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** A printed class record form, filled in by hand. */
function ClassRecordForm({ s }: { s: Sheet }) {
  const names = ["Aquino", "Bautista", "Castillo", "Dela Cruz", "Esguerra", "Fernandez"];
  return (
    <div className="h5-form">
      <p className="h5-form-school">Ramon Magsaysay Memorial Colleges</p>
      <p className="h5-form-title">Class record: attendance</p>
      <p className="h5-form-fields"><span>Subject <b>IT 105</b></span><span>Sem <b>2nd</b></span><span>Set <b>B</b></span></p>
      <table>
        <thead>
          <tr><th>Name</th>{s.dates.map((d) => <th key={d}><b>{d}</b></th>)}</tr>
        </thead>
        <tbody>
          {names.map((n, r) => (
            <tr key={n}>
              <td><b>{n}</b></td>
              {s.dates.map((d, c) => {
                const m = markOf(s.seed, r, c);
                return <td key={d}><b className={m === "A" ? "is-a" : ""}>{m === "P" ? "/" : m}</b></td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const CAPTIONS = [
  { k: "01", t: "Excel files in one folder. Paper sheets in another.", s: "Each class, set and year level is kept on its own." },
  { k: "02", t: "Finding one record means opening them one by one.", s: "Which file had September? Which copy is the latest?" },
  { k: "03", t: "Absences are counted by hand, and a lost sheet is a lost record.", s: "Nobody notices a student is near the limit until it is too late." },
  { k: "04", t: "One system. Every record, by class and by date.", s: "Saved once, found in seconds, counted for you." },
];

// how far each loose sheet "floats" above the desk on the way in (desk = 0.55)
const LIFT = [0.86, 0.74, 0.95, 0.7, 0.9, 0.8, 1];

function SheetCard({ s, i, p, t }: { s: Sheet; i: number; p: MotionValue<number>; t: MotionValue<number> }) {
  const depth = useDepth(t, LIFT[i % LIFT.length], { base: 0.55, phase: "in" });
  const drift = (i % 2 ? 1 : -1) * (1.5 + (i % 3));
  const x = useTransform(p, [0, 0.16, 0.6], [`${s.x}vw`, `${s.x + drift * 0.4}vw`, "0vw"]);
  const y = useTransform(p, [0, 0.16, 0.6], [`${s.y}vh`, `${s.y - drift}vh`, `${-i * 0.6}vh`]);
  const r = useTransform(p, [0, 0.6], [s.r, (i % 2 ? 1 : -1) * 1.5]);
  const lostY = useTransform(p, [0.3, 0.5], ["0vh", "70vh"]);
  const lostR = useTransform(p, [0.3, 0.5], [0, 38]);
  const lostO = useTransform(p, [0.42, 0.5], [1, 0]);
  const stackO = useTransform(p, [0.62, 0.68], [1, 1]);
  return (
    <motion.div className={`h2-sheet-pos is-${s.kind}`} style={{ x, y, rotate: r, opacity: stackO, zIndex: 10 - i }}>
      <motion.div style={{ y: depth }}>
      <motion.div
        className={`h5-sheet is-${s.kind}`}
        style={s.lost ? { y: lostY, rotate: lostR, opacity: lostO } : undefined}
      >
        {s.kind === "xlsx" ? <SpreadsheetWindow s={s} /> : s.kind === "note" ? <NotebookPage s={s} /> : <ClassRecordForm s={s} />}
      </motion.div>
      </motion.div>
    </motion.div>
  );
}

function Caption({ c, i, p }: { c: (typeof CAPTIONS)[number]; i: number; p: MotionValue<number> }) {
  const a = i * 0.25;
  const o = useTransform(
    p,
    i === 0 ? [0, 0.19, 0.23] : i === 3 ? [a, a + 0.04, 1] : [a, a + 0.04, a + 0.19, a + 0.23],
    i === 0 ? [1, 1, 0] : i === 3 ? [0, 1, 1] : [0, 1, 1, 0],
  );
  const y = useTransform(p, [a, a + 0.04], [24, 0]);
  return (
    <motion.div className="h2-cap" style={{ opacity: o, y: i === 0 ? 0 : y }}>
      <span className="h2-cap-k">{c.k} / 04</span>
      <p className="h2-cap-t">{c.t}</p>
      <p className="h2-cap-s">{c.s}</p>
    </motion.div>
  );
}

export default function OldWay() {
  const ref = useRef<HTMLElement>(null);
  const { p, cover, still } = useStage(ref, 1, { covered: true });
  const t = useFrameTop(ref);
  const deskY = useDepth(t, 0.55, { phase: "in" });
  const headY = useDepth(t, 0.78, { base: 0.55, phase: "in" });
  const clipY = useTransform(p, [0.6, 0.68], ["-40vh", "0vh"]);
  const clipO = useTransform(p, [0.6, 0.63], [0, 1]);
  const stampO = useTransform(p, [0.7, 0.72], [0, 1]);
  const stampS = useTransform(p, [0.7, 0.74], [1.5, 1]);
  const notesO = useTransform(p, [0.78, 0.86], [0, 1]);
  const bar = useTransform(p, [0, 1], ["0%", "100%"]);

  return (
    <section ref={ref} id="old-way" className={`h2-stage h2-old${still ? " is-still" : ""}`} data-rail="The problem">
      <Pin cover={cover} exit="push" depth={deskY} className="h3-desk">
        <motion.div className="h2-old-head" style={{ y: headY }}>
          <p className="h3-kicker"><b className="h3-kn">02</b>The problem</p>
          <div className="h2-cap-stack">
            {CAPTIONS.map((c, i) => <Caption key={c.k} c={c} i={i} p={p} />)}
          </div>
          <div className="h2-old-bar"><motion.i style={{ width: bar }} /></div>
        </motion.div>

        <div className="h2-old-table" aria-hidden="true">
          {SHEETS.map((s, i) => <SheetCard key={s.name} s={s} i={i} p={p} t={t} />)}

          {/* the stack is clipped together and stamped: one record */}
          <motion.div className="h3-stack-clip" style={{ y: clipY, opacity: clipO }}>
            <BinderClip />
          </motion.div>
          <motion.div className="h3-stack-stamp" style={{ opacity: stampO, scale: stampS }}>
            <Stamp text="ONE RECORD" tone="ink" sub="BY CLASS · BY DATE" />
          </motion.div>
          <motion.ul className="h3-stack-notes" style={{ opacity: notesO }}>
            <li><b>01</b> Saved once, the moment you tap Save</li>
            <li><b>02</b> Found by class, date or student</li>
            <li><b>03</b> Absences counted for you</li>
          </motion.ul>
        </div>
      </Pin>
    </section>
  );
}
