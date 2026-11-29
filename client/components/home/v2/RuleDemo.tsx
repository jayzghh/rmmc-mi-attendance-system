import { motion } from "framer-motion";
import { useMemo, useRef, useState } from "react";
import { absenceStanding, DEFAULT_ABSENCE_RULES } from "@/lib/attendance-report";
import { BlurIn } from "./motion";
import { useDepth, useFrameTop } from "./useStage";

/*
 * Interactive: tap the dates to mark one student in one subject. The status
 * is computed by the same function the admin pages use (absenceStanding),
 * with the school rule: 4 absences, or 3 in a row.
 */
type S = "" | "Present" | "Late" | "Absent";
const NEXT: Record<S, S> = { "": "Present", Present: "Late", Late: "Absent", Absent: "" };
const SHORT: Record<S, string> = { "": "·", Present: "P", Late: "L", Absent: "A" };
const DATES = ["Aug 18", "Aug 20", "Aug 25", "Aug 27", "Sep 1", "Sep 3", "Sep 8", "Sep 10", "Sep 15", "Sep 17"];
const START: S[] = ["Present", "Absent", "Present", "Late", "Absent", "Present", "Absent", "", "", ""];


export default function RuleDemo() {
  const [marks, setMarks] = useState<S[]>(START);
  // parallax on the way in: the sample card rises early, over the ink page
  // before it; the heading comes up a little behind the page
  const ref = useRef<HTMLElement>(null);
  const t = useFrameTop(ref);
  const cardY = useDepth(t, 0.68, { phase: "in" });
  const copyY = useDepth(t, 1.2, { phase: "in" });
  const rules = DEFAULT_ABSENCE_RULES;
  const st = useMemo(() => absenceStanding(marks.map((m) => m || null), rules), [marks, rules]);
  const marked = marks.filter(Boolean).length;
  const attended = marks.filter((m) => m === "Present" || m === "Late").length;
  const rate = marked ? Math.round((attended / marked) * 1000) / 10 : null;
  const count = (k: S) => marks.filter((m) => m === k).length;

  return (
    <section ref={ref} id="rule" className="h2-rule" data-rail="The rule">
      <div className="h2-rule-inner">
        <motion.div className="h2-rule-copy" style={{ y: copyY }}>
          <p className="h3-kicker"><b className="h3-kn">04</b>Try it: tap the dates</p>
          <h2 className="h2-h2 is-dark h2-mb"><BlurIn text="The absence limit," /><br /><BlurIn as="em" text="counted for you." delay={0.3} /></h2>
          <p className="h2-rule-lede">
            A student reaches the limit at <b>{rules.maxAbsences} absences</b> or <b>{rules.maxConsecutive} absences in a row</b> in one subject. One step before that, the system shows a <b>Close to the limit</b> warning, so the instructor and the department head can act early. The department head can change the limit in Settings.
          </p>
        </motion.div>

        <motion.div className="h2-rule-lift" style={{ y: cardY }}>
          {/* The student panel exactly as the department head sees it on the Students page. */}
          <div className="h5-panel h5-app">
            <div className="h5-panel-head">
              <span className={`h5-mono is-${st.level}`} aria-hidden="true">AD</span>
              <div className="h5-panel-who">
                <b className="h5-head">Dela Cruz, Angelica</b>
                <small>24-211-004, BSIT, 2nd Year, Set A</small>
              </div>
              <button type="button" className="h5-reset" onClick={() => setMarks(START)}>Reset</button>
            </div>
            <div className="h5-standing" aria-live="polite">
              {st.level === "limit" || st.level === "warning" ? (
                <motion.span key={st.level} className={`reg-stamp ${st.level === "limit" ? "is-missed" : "is-wait"}`} initial={{ scale: 1.25, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: "spring", stiffness: 520, damping: 24 }}>
                  {st.level === "limit" ? "Reached the limit" : "Close to the limit"}
                </motion.span>
              ) : (
                <span className="h5-quiet-status">{st.level === "ok" ? "Good standing" : "No records yet"}</span>
              )}
              <small>{st.note.replace(" — ", ": ")}</small>
            </div>
            <div className="h5-tiles">
              <div className="is-p"><b>{count("Present")}</b><span>present</span></div>
              <div className="is-l"><b>{count("Late")}</b><span>late</span></div>
              <div className="is-a"><b>{count("Absent")}</b><span>absent</span></div>
              <div className="is-r"><b>{rate === null ? "–" : `${rate}%`}</b><span>attended</span></div>
            </div>
            <p className="h5-rule-line">Absence limit in each subject: {rules.maxAbsences} absences or {rules.maxConsecutive} in a row. This student: <b>{st.absences} absences</b>, longest run <b>{st.longestRun}</b>.</p>
            <section className="h5-subject">
              <div className="h5-subject-head">
                <div>
                  <b className="h5-head"><span>IT 211</span> Web Systems</b>
                  <small>2nd Year Set A, Bea Santos</small>
                </div>
              </div>
              <div className="h5-days" role="group" aria-label="Attendance per date. Tap a date to change it.">
                {marks.map((m, i) => (
                  <button
                    key={DATES[i]}
                    type="button"
                    className={`h5-day is-${m ? m.toLowerCase() : "empty"}`}
                    onClick={() => setMarks((cur) => cur.map((x, k) => (k === i ? NEXT[x] : x)))}
                    aria-label={`${DATES[i]}: ${m || "not held yet"}. Tap to change.`}
                    data-cursor-label="Tap"
                  >
                    <motion.span key={m || "none"} initial={{ scale: 1.35 }} animate={{ scale: 1 }} transition={{ type: "spring", stiffness: 600, damping: 24 }}>{m ? SHORT[m] : ""}</motion.span>
                    <small>{DATES[i]}</small>
                  </button>
                ))}
              </div>
            </section>
            <p className="h5-tap">Tap a date to switch it between Present, Late, Absent and not held yet.</p>
          </div>
        </motion.div>
      </div>
    </section>
  );
}
