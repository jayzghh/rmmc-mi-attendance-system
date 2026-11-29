import { animate, motion, useMotionValue, useReducedMotion, useSpring, useTransform, type MotionValue } from "framer-motion";
import { useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent, type ReactNode } from "react";
import { absenceStanding, DEFAULT_ABSENCE_RULES } from "@/lib/attendance-report";
import { useHomeMotion } from "./motion";
import { DotStamp, Icon, Stamp, type IconName, type Tone } from "./paper";
import { easeInOut, Pin, useArrival } from "./Pin";
import { ASSET, useDepth, useFrameTop, useStage } from "./useStage";

/*
 * Who uses it: index cards pinned to a cork board.
 * - On wide screens the board pans sideways while you scroll down.
 * - Each card hangs from its push pin: it sways when the board moves and
 *   when the pointer brushes past it.
 * - Turn a card over to try the one thing that role does most, with sample
 *   data (nothing is saved). The student card uses the same absence rule as
 *   the real reports (absenceStanding).
 * - Leaving, the board falls behind and the cards peel away at their own pace.
 */
const PANELS = [
  {
    n: "01",
    icon: "clipboard" as IconName,
    who: "Instructor",
    line: "Records the roll call.",
    items: [
      "Claim a class once with the assignment code",
      "Mark Present, Late or Absent, or “No class today”",
      "See the summary and history of every class",
      "Print or export the class report, or send it to the department head",
    ],
  },
  {
    n: "02",
    icon: "folder" as IconName,
    who: "Department Head",
    line: "Keeps the department organized.",
    items: [
      "Create classes and import the student list from Excel",
      "Give each instructor an assignment code",
      "Monitor attendance on the class calendar",
      "See students near the limit and mail their instructor",
    ],
  },
  {
    n: "03",
    icon: "school" as IconName,
    who: "Top Admin",
    line: "Sees every department.",
    items: [
      "The Information Technology department’s head account",
      "Everything a department head does, for IT",
      "A view-only look at every other department",
      "Approves Admin requests and manages departments",
    ],
  },
];

function useWide(): boolean {
  const [wide, setWide] = useState(true);
  useEffect(() => {
    let mq: MediaQueryList | null = null;
    try {
      mq = window.matchMedia("(min-width: 960px)");
    } catch {
      return;
    }
    const on = () => setWide(!!mq?.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq?.removeEventListener("change", on);
  }, []);
  return wide;
}

/* ---------- the backs: one small thing each role does ---------- */

type PLA = "P" | "L" | "A" | null;
function InstructorBack() {
  const start: PLA[] = [null, null, null, null];
  const [m, setM] = useState<PLA[]>(start);
  const [saved, setSaved] = useState(false);
  const marked = m.filter(Boolean) as Exclude<PLA, null>[];
  const attended = marked.filter((x) => x === "P" || x === "L").length;
  const pct = marked.length ? Math.round((attended / marked.length) * 1000) / 10 : null;
  const tap = (i: number, k: Exclude<PLA, null>) => {
    if (saved) return;
    setM((cur) => cur.map((x, j) => (j === i ? (x === k ? null : k) : x)));
  };
  // unmarked students are saved as Absent, as in the system
  const save = () => {
    setM((cur) => cur.map((x) => x ?? "A"));
    setSaved(true);
  };
  return (
    <>
      <p className="h3-back-k">Sample class · IT 211 · Sep 22</p>
      <h4>Take the roll call</h4>
      <ul className="h3-mini-roll">
        {m.map((x, i) => (
          <li key={i}>
            <span>Student {String(i + 1).padStart(2, "0")}</span>
            <span className="h3-mini-pla">
              {(["P", "L", "A"] as const).map((k) => (
                <button key={k} type="button" className={`is-${k.toLowerCase()}${x === k ? " is-on" : ""}`} onClick={() => tap(i, k)} aria-pressed={x === k} aria-label={`Student ${i + 1}: ${k === "P" ? "Present" : k === "L" ? "Late" : "Absent"}`}>
                  {k}
                </button>
              ))}
            </span>
          </li>
        ))}
      </ul>
      <p className="h3-back-sum" aria-live="polite">
        {pct === null ? "Tap P, L or A." : `${pct}% attended · ${marked.filter((x) => x === "P").length} present · ${marked.filter((x) => x === "L").length} late · ${marked.filter((x) => x === "A").length} absent`}
      </p>
      <div className="h3-back-actions">
        {saved ? (
          <>
            <span className="h3-back-stamp"><Stamp text="SAVED" tone="p" /></span>
            <button type="button" className="h3-back-link" onClick={() => { setM(start); setSaved(false); }}>Start over</button>
          </>
        ) : (
          <button type="button" className="h3-back-btn" onClick={save}>Save attendance</button>
        )}
      </div>
    </>
  );
}

function code8(): string {
  const b = new Uint32Array(8);
  try {
    crypto.getRandomValues(b);
  } catch {
    for (let i = 0; i < 8; i++) b[i] = Math.floor(Math.random() * 10);
  }
  return Array.from(b, (x) => String(x % 10)).join("");
}
function HeadBack() {
  const [code, setCode] = useState(code8);
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  };
  return (
    <>
      <p className="h3-back-k">Sample class · IT 211 · BSIT 2 · Set A</p>
      <h4>Give the class its code</h4>
      <p className="h3-back-p">Every class gets its own 8-digit code. The instructor types it once to claim the class.</p>
      <motion.p key={code} className="h3-code" initial={{ y: 10, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }} aria-live="polite">
        {code.slice(0, 4)}<span>{code.slice(4)}</span>
      </motion.p>
      <div className="h3-back-actions">
        <button type="button" className="h3-back-btn" onClick={() => setCode(code8())}>New code</button>
        <button type="button" className="h3-back-link" onClick={copy}>{copied ? "Copied" : "Copy"}</button>
      </div>
    </>
  );
}

type Req = "open" | "approved" | "declined";
function AdminBack() {
  const [r, setR] = useState<Req[]>(["open", "open"]);
  const set = (i: number, v: Req) => setR((cur) => cur.map((x, j) => (j === i ? v : x)));
  return (
    <>
      <p className="h3-back-k">Sample requests</p>
      <h4>Admin requests</h4>
      <ul className="h3-reqs">
        {r.map((x, i) => (
          <li key={i}>
            <div>
              <b>Request {i + 1}</b>
              <small>Wants a department head account</small>
            </div>
            {x === "open" ? (
              <span className="h3-req-btns">
                <button type="button" className="h3-back-btn is-sm" onClick={() => set(i, "approved")}>Approve</button>
                <button type="button" className="h3-back-link" onClick={() => set(i, "declined")}>Decline</button>
              </span>
            ) : (
              <motion.span className="h3-req-stamp" initial={{ scale: 1.6, opacity: 0, rotate: -12 }} animate={{ scale: 1, opacity: 1, rotate: -6 }} transition={{ type: "spring", stiffness: 520, damping: 22 }}>
                <Stamp text={x === "approved" ? "APPROVED" : "DECLINED"} tone={x === "approved" ? "p" : "a"} />
              </motion.span>
            )}
          </li>
        ))}
      </ul>
      <p className="h3-back-p">Every other department: view only.</p>
      <div className="h3-back-actions">
        <button type="button" className="h3-back-link" onClick={() => setR(["open", "open"])}>Reset</button>
      </div>
    </>
  );
}

const LEVEL = { none: "No records yet", ok: "On track", warning: "Warning", limit: "Reached limit" } as const;
const LEVEL_TONE: Record<keyof typeof LEVEL, Tone> = { none: "ink", ok: "p", warning: "l", limit: "a" };
function StudentBack() {
  const [absent, setAbsent] = useState(1);
  const rules = DEFAULT_ABSENCE_RULES;
  // absences on different days, with classes attended in between
  const st = useMemo(() => absenceStanding(Array.from({ length: absent }, () => ["Present", "Absent"]).flat().concat("Present"), rules), [absent, rules]);
  return (
    <>
      <p className="h3-back-k">Sample student · GE 104</p>
      <h4>How close to the limit?</h4>
      <div className="h3-abs">
        <div className="h3-abs-dots" aria-hidden="true">
          {Array.from({ length: rules.maxAbsences }, (_, i) => (
            <span key={i}>{i < absent ? <DotStamp letter="A" tone="a" /> : <i />}</span>
          ))}
        </div>
        <motion.span key={st.level} className="h3-abs-stamp" initial={{ scale: 1.5, opacity: 0, rotate: -10 }} animate={{ scale: 1, opacity: 1, rotate: -4 }} transition={{ type: "spring", stiffness: 520, damping: 22 }}>
          <Stamp text={LEVEL[st.level].toUpperCase()} tone={LEVEL_TONE[st.level]} />
        </motion.span>
      </div>
      <p className="h3-back-sum" aria-live="polite">{st.note.replace(" — ", ": ")}</p>
      <div className="h3-back-actions">
        <button type="button" className="h3-back-btn" disabled={absent >= rules.maxAbsences} onClick={() => setAbsent((a) => Math.min(rules.maxAbsences, a + 1))}>Mark one more absence</button>
        <button type="button" className="h3-back-link" disabled={absent <= 0} onClick={() => setAbsent((a) => Math.max(0, a - 1))}>Undo</button>
      </div>
    </>
  );
}

/* ---------- a hanging, turnable card ---------- */

function HangingCard({
  i,
  className,
  front,
  back,
  sway,
  arriveX,
  leaveY,
  label,
}: {
  i: number;
  className?: string;
  front: ReactNode;
  back: ReactNode;
  sway: MotionValue<number>;
  arriveX: MotionValue<string>;
  leaveY: MotionValue<number>;
  label: string;
}) {
  const reduce = useReducedMotion() ?? false;
  const [turned, setTurned] = useState(false);
  // the hidden side of the card can't be tabbed into or clicked
  const backRef = useRef<HTMLDivElement>(null);
  const frontRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const b = backRef.current;
    const f = frontRef.current;
    if (b) { if (turned) b.removeAttribute("inert"); else b.setAttribute("inert", ""); }
    if (f) { if (turned) f.setAttribute("inert", ""); else f.removeAttribute("inert"); }
  }, [turned]);
  // each card swings on its own pin, with its own weight
  const swing = useSpring(sway, { stiffness: 40 + i * 8, damping: 7 + i * 0.6, mass: 1 });
  const kick = useMotionValue(0);
  // a card that is turned over hangs still, so its buttons are easy to tap
  const live = useMotionValue(1);
  useEffect(() => {
    const c = animate(live, turned ? 0 : 1, { duration: 0.35, ease: [0.22, 1, 0.36, 1] });
    return () => c.stop();
  }, [turned, live]);
  const rotate = useTransform([swing, kick, live], ([a, b, k]: number[]) => (reduce ? 0 : (a + b) * k));
  const last = useRef(0);
  // brushing past a card nudges it; a turned-over card stays still so it can be used
  const brush = (e: RPointerEvent) => {
    if (reduce || turned || e.pointerType !== "mouse") return;
    const now = performance.now();
    if (now - last.current < 160 || Math.abs(e.movementX) < 3) return;
    last.current = now;
    animate(kick, 0, { type: "spring", velocity: Math.max(-36, Math.min(36, e.movementX * 2)), stiffness: 55, damping: 5 });
  };
  return (
    <motion.article className={`h3-rcard ${className ?? ""}`} style={{ x: arriveX, y: leaveY, rotate }} onPointerMove={brush}>
      <i className="h3-pushpin" aria-hidden="true" />
      <motion.div className="h3-rcard-inner" animate={{ rotateY: turned ? 180 : 0 }} transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 120, damping: 17 }}>
        <div className={`h2-role h3-face is-front${className?.includes("is-students") ? " h2-role-students" : ""}`} aria-hidden={turned}>
          <div ref={frontRef} className="h3-front">
            <button type="button" className="h3-turn" onClick={() => setTurned(true)} aria-label={`Turn over: try what the ${label} does`}>
              Try it <span aria-hidden="true">↻</span>
            </button>
            {front}
          </div>
        </div>
        <div className="h2-role h3-face is-back" aria-hidden={!turned}>
          <div className="h3-back" ref={backRef}>
            <button type="button" className="h3-turn" onClick={() => setTurned(false)}>
              Turn back <span aria-hidden="true">↺</span>
            </button>
            {back}
          </div>
        </div>
      </motion.div>
    </motion.article>
  );
}

const BACKS = [<InstructorBack key="i" />, <HeadBack key="h" />, <AdminBack key="a" />];
// how fast each card leaves when the board falls behind (board = 0.6)
const PEEL = [1.22, 1.5, 1.12, 1.4];

function CardLayer({ i, wide, t, children }: { i: number; wide: boolean; t: MotionValue<number>; children: (x: MotionValue<string>, y: MotionValue<number>) => ReactNode }) {
  const arrival = useArrival();
  const none = useMotionValue(1);
  const e = arrival?.enter === "pan" ? arrival.e : none;
  // on the way in, later cards trail behind the board (sideways parallax)
  const arriveX = useTransform(e, (a) => (a >= 1 ? "0vw" : `${((1 - easeInOut(a)) * (6 + i * 9)).toFixed(2)}vw`));
  // on the way out, each card peels off the falling board at its own pace
  const leaveY = useDepth(t, wide ? PEEL[i] : 1, { base: wide ? 0.6 : 1, phase: "out" });
  return <>{children(arriveX, leaveY)}</>;
}

export default function Roles() {
  const ref = useRef<HTMLElement>(null);
  const wide = useWide();
  const { p, cover, still } = useStage(ref, 0, { lead: wide });
  const flat = still || !wide;
  const zero = useMotionValue("0%");
  const slide = useTransform(p, [0.05, 0.95], ["0%", "-50%"]);
  const x = flat ? zero : slide;
  const imgY = useTransform(p, [0.55, 1], ["24%", "0%"]);
  const bar = useTransform(p, [0.05, 0.95], ["0%", "100%"]);
  const still0 = useMotionValue(0);

  // leaving: the board falls behind the next page
  const t = useFrameTop(ref);
  const boardY = useDepth(t, flat ? 1 : 0.6, { phase: "out" });

  // the board's movement makes the hanging cards sway
  const { velocity } = useHomeMotion();
  const sway = useTransform(velocity, (v) => {
    const prog = p.get();
    const moving = flat || (prog > 0.03 && prog < 0.97);
    return moving ? Math.max(-8, Math.min(8, -v * (flat ? 0.07 : 0.3))) : 0;
  });

  const student = (
    <>
      <div className="h3-role-top">
        <Icon name="idcard" size={30} />
        <span className="h2-role-n">04</span>
      </div>
      <h3>Students</h3>
      <p className="h2-role-line">The people the records are for.</p>
      <p className="h2-role-text">Right records protect students too: no lost sheets, no wrong counts, and a warning before anyone reaches the limit.</p>
      <div className="h2-record" aria-label="Sample: one student's standing in each subject">
        {[
          { c: "IT 211", n: "No absences", l: "ok", t: "On track" },
          { c: "IT 105", n: "3 absences, 1 more reaches the limit", l: "warning", t: "Warning" },
          { c: "GE 104", n: "1 absence, 3 left", l: "ok", t: "On track" },
        ].map((r) => (
          <div key={r.c} className="h2-record-row">
            <span className="h2-record-code">{r.c}</span>
            <small>{r.n}</small>
            <em className={`is-${r.l}`}>{r.t}</em>
          </div>
        ))}
      </div>
      <motion.img className="h3-role-photo" src={ASSET.single} alt="An RMMC-MI student in uniform" style={{ y: flat ? 0 : imgY }} />
    </>
  );

  return (
    <section ref={ref} id="roles" className={`h2-stage h2-roles${flat ? " is-flat" : " h3-lead"}`} data-rail="Who uses it">
      <Pin cover={flat ? still0 : cover} depth={boardY} className="h3-cork">
        <div className="h2-roles-head">
          <p className="h3-kicker"><b className="h3-kn">05</b>Who uses it</p>
          <p className="h3-roles-hint" aria-hidden="true">Turn a card over to try it</p>
          <div className="h2-roles-bar"><motion.i style={{ width: flat ? "100%" : bar }} /></div>
        </div>
        <motion.div className="h2-roles-track" style={{ x }} data-cursor-label={flat ? undefined : "Scroll"}>
          {PANELS.map((r, i) => (
            <CardLayer key={r.n} i={i} wide={!flat} t={t}>
              {(ax, ly) => (
                <HangingCard
                  i={i}
                  sway={sway}
                  arriveX={ax}
                  leaveY={ly}
                  label={r.who}
                  front={
                    <>
                      <div className="h3-role-top">
                        <Icon name={r.icon} size={30} />
                        <span className="h2-role-n">{r.n}</span>
                      </div>
                      <h3>{r.who}</h3>
                      <p className="h2-role-line">{r.line}</p>
                      <ul>
                        {r.items.map((it) => <li key={it}>{it}</li>)}
                      </ul>
                    </>
                  }
                  back={BACKS[i]}
                />
              )}
            </CardLayer>
          ))}
          <CardLayer i={3} wide={!flat} t={t}>
            {(ax, ly) => <HangingCard i={3} className="is-students" sway={sway} arriveX={ax} leaveY={ly} label="student" front={student} back={<StudentBack />} />}
          </CardLayer>
        </motion.div>
      </Pin>
    </section>
  );
}
