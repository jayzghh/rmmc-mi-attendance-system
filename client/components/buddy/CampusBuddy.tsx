import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, EyeSlash, GearSix, SpeakerSimpleSlash, SpeakerSimpleHigh, X as XIcon } from "@phosphor-icons/react";
import type { DayPart } from "@/lib/daypart";
import Owl, { type OwlMood } from "./Owl";
import { usePref } from "@/lib/preferences";
import {
  PERSONALITY_LABEL,
  greetLine,
  pokeLine,
  reminderLines,
  shiftLine,
  tipLine,
  type BuddyFacts,
  type BuddyLine,
  type BuddyRole,
  type Personality,
} from "./lines";

interface Prefs {
  personality: Personality;
  quiet: boolean;
  hidden: boolean;
}
const DEFAULT_PREFS: Prefs = { personality: "cheerful", quiet: false, hidden: false };

function normalizePrefs(raw: unknown): Prefs {
  if (!raw || typeof raw !== "object") return DEFAULT_PREFS;
  const p = raw as Partial<Prefs>;
  return {
    personality: p.personality === "professional" || p.personality === "chill" ? p.personality : "cheerful",
    quiet: Boolean(p.quiet),
    hidden: Boolean(p.hidden),
  };
}

const AUTO_EVERY_MS = 38_000;

/**
 * Hoot, the campus buddy that lives in the dashboard banner.
 * Greets the user, changes with the time of day, reacts to clicks and gives real-data reminders.
 */
export default function CampusBuddy({
  role,
  name,
  part,
  facts,
  userKey,
  size = 140,
}: {
  role: BuddyRole;
  name: string;
  part: DayPart;
  facts: BuddyFacts;
  userKey: string;
  size?: number;
}) {
  const reduce = useReducedMotion();
  const storeKey = `rmmc-buddy:${userKey || "guest"}`;
  // Shared with Settings → Preferences: a change there applies here at once.
  const [prefs, savePrefs] = usePref<Prefs>(storeKey, DEFAULT_PREFS, normalizePrefs);
  const setPrefs = (next: Partial<Prefs>) => savePrefs({ ...prefs, ...next });

  const [line, setLine] = useState<BuddyLine | null>(null);
  const [typed, setTyped] = useState("");
  const [waving, setWaving] = useState(false);
  const [mood, setMood] = useState<OwlMood>("normal");
  const [bounceKey, setBounceKey] = useState(0);
  const [look, setLook] = useState({ x: 0, y: 0 });
  const [menuOpen, setMenuOpen] = useState(false);
  const [hoverBubble, setHoverBubble] = useState(false);

  const owlRef = useRef<HTMLButtonElement>(null);
  const counter = useRef(0);
  const reminderIdx = useRef(0);
  const hideTimer = useRef<number>();
  const firstPart = useRef(part);
  const lineRef = useRef<BuddyLine | null>(null);
  lineRef.current = line;

  const p = prefs.personality;
  const reminders = useMemo(
    () => reminderLines(p, role, facts, part, new Date().getHours()),
    // facts is a new object each render on the pages; compare by content.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [p, role, part, JSON.stringify(facts)],
  );

  const say = useCallback((next: BuddyLine) => {
    window.clearTimeout(hideTimer.current);
    setLine(next);
    setTyped(reduce ? next.text : "");
  }, [reduce]);

  // Typewriter effect; the beak moves while text is being typed.
  const talking = !!line && typed.length < line.text.length;
  useEffect(() => {
    if (!line || typed.length >= line.text.length) return;
    const t = window.setTimeout(() => setTyped(line.text.slice(0, typed.length + 1)), 24);
    return () => window.clearTimeout(t);
  }, [line, typed]);

  // Hide the bubble a while after it finishes typing (not while hovered).
  useEffect(() => {
    if (!line || talking || hoverBubble) return;
    const hold = line.link ? 11_000 : Math.max(5_000, line.text.length * 70);
    hideTimer.current = window.setTimeout(() => setLine(null), hold);
    return () => window.clearTimeout(hideTimer.current);
  }, [line, talking, hoverBubble]);

  const wave = useCallback(() => {
    if (reduce) return;
    setWaving(true);
    window.setTimeout(() => setWaving(false), 1700);
  }, [reduce]);

  // Always read the latest reminders (data may load after Hoot appears).
  const remindersRef = useRef(reminders);
  remindersRef.current = reminders;
  const nextReminder = useCallback((): BuddyLine | null => {
    const list = remindersRef.current;
    if (list.length === 0) return null;
    const r = list[reminderIdx.current % list.length];
    reminderIdx.current += 1;
    return r;
  }, []);

  // Greeting on arrival, then the most important reminder.
  useEffect(() => {
    if (prefs.hidden) return;
    const t1 = window.setTimeout(() => {
      wave();
      say(greetLine(p, part, name, Math.floor(Math.random() * 10)));
    }, 900);
    const t2 = window.setTimeout(() => {
      const r = nextReminder();
      if (r) say(r);
    }, 8_500);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
    // Only on mount / when shown again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefs.hidden]);

  // Time-of-day change while the page is open.
  useEffect(() => {
    if (part === firstPart.current) return;
    firstPart.current = part;
    if (prefs.hidden) return;
    wave();
    say(shiftLine(p, part, name));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [part]);

  // Auto talk: reminders and tips every ~40s (off in quiet mode).
  useEffect(() => {
    if (prefs.quiet || prefs.hidden) return;
    const id = window.setInterval(() => {
      if (document.hidden) return;
      counter.current += 1;
      const useTip = counter.current % 3 === 0;
      const next = useTip ? tipLine(p, role, counter.current) : nextReminder() ?? tipLine(p, role, counter.current);
      if (lineRef.current) return; // don't interrupt
      say(next);
    }, AUTO_EVERY_MS);
    return () => window.clearInterval(id);
  }, [prefs.quiet, prefs.hidden, p, role, nextReminder, say]);

  // Eyes follow the mouse.
  useEffect(() => {
    if (reduce || prefs.hidden) return;
    let raf = 0;
    const onMove = (e: MouseEvent) => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const el = owlRef.current;
        if (!el) return;
        const r = el.getBoundingClientRect();
        const cx = r.left + r.width / 2;
        const cy = r.top + r.height * 0.45;
        setLook({ x: (e.clientX - cx) / 260, y: (e.clientY - cy) / 220 });
      });
    };
    window.addEventListener("mousemove", onMove);
    return () => {
      window.removeEventListener("mousemove", onMove);
      cancelAnimationFrame(raf);
    };
  }, [reduce, prefs.hidden]);

  const onOwlClick = () => {
    setBounceKey((k) => k + 1);
    setMood("happy");
    window.setTimeout(() => setMood("normal"), 1300);
    counter.current += 1;
    const shownAll = reminderIdx.current >= remindersRef.current.length;
    const next = !shownAll ? nextReminder() : counter.current % 2 === 0 ? tipLine(p, role, counter.current) : pokeLine(p, name, counter.current);
    if (next) say(next);
  };

  if (prefs.hidden) {
    return (
      <button
        type="button"
        onClick={() => setPrefs({ hidden: false })}
        className="absolute bottom-14 right-5 z-20 hidden items-center gap-2 rounded-full border border-white/25 bg-white/15 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur-md transition hover:bg-white/25 lg:inline-flex"
      >
        <span aria-hidden="true">🦉</span> Show Hoot
      </button>
    );
  }

  return (
    <div className="absolute bottom-12 right-5 z-20 hidden flex-col items-end lg:flex" style={{ width: Math.max(size + 120, 270) }}>
      {/* speech bubble */}
      <div className="mb-1 min-h-[1px] w-full" aria-live="polite">
        <AnimatePresence>
          {line && (
            <motion.div
              key={line.id + line.text}
              initial={{ opacity: 0, y: 10, scale: 0.92 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 6, scale: 0.95 }}
              transition={{ type: "spring", stiffness: 320, damping: 24 }}
              style={{ originX: 0.85, originY: 1 }}
              onMouseEnter={() => setHoverBubble(true)}
              onMouseLeave={() => setHoverBubble(false)}
              className="relative ml-auto max-w-[270px] rounded-2xl border-2 border-[#1d2148] bg-white px-4 py-3 text-[13px] font-medium leading-5 text-[#1d2148] shadow-[0_6px_0_#1d2148]"
            >
              <button
                type="button"
                onClick={() => setLine(null)}
                className="absolute -right-2 -top-2 grid h-6 w-6 place-items-center rounded-full border-2 border-[#1d2148] bg-white text-[#1d2148] transition hover:bg-[#eef0ff]"
                aria-label="Close message"
              >
                <XIcon size={11} weight="bold" />
              </button>
              <p className="pr-1">
                <span className="mr-1 font-display text-[11px] font-extrabold uppercase tracking-wider text-[#4b5bdc]">Hoot</span>
                {typed}
                {talking && <span className="ml-0.5 inline-block h-3 w-[2px] animate-pulse bg-[#1d2148] align-middle" />}
              </p>
              {line.link && !talking && (
                <Link
                  to={line.link.to}
                  className="mt-2 inline-flex items-center gap-1 rounded-lg bg-[#4b5bdc] px-2.5 py-1 text-[11px] font-bold text-white transition hover:bg-[#3a48c0]"
                >
                  {line.link.label} <ArrowRight size={11} weight="bold" />
                </Link>
              )}
              <span className="absolute -bottom-[11px] right-14 h-4 w-4 rotate-45 border-b-2 border-r-2 border-[#1d2148] bg-white" aria-hidden="true" />
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <div className="relative flex items-end gap-1">
        {/* settings */}
        <div className="relative mb-2">
          <button
            type="button"
            onClick={() => { setLine(null); setMenuOpen((o) => !o); }}
            className="grid h-8 w-8 place-items-center rounded-full border border-white/25 bg-white/15 text-white backdrop-blur-md transition hover:bg-white/25"
            aria-label="Hoot settings"
            aria-expanded={menuOpen}
          >
            <GearSix size={16} weight="bold" />
          </button>
          <AnimatePresence>
            {menuOpen && (
              <motion.div
                initial={{ opacity: 0, x: 8, scale: 0.96 }}
                animate={{ opacity: 1, x: 0, scale: 1 }}
                exit={{ opacity: 0, x: 8, scale: 0.96 }}
                transition={{ duration: 0.16 }}
                className="absolute bottom-0 right-full mr-2 w-56 rounded-2xl border-2 border-[#1d2148] bg-white p-3 text-[#1d2148] shadow-[0_6px_0_#1d2148]"
              >
                <p className="text-[10px] font-bold uppercase tracking-wider text-[#5a6086]">Hoot&apos;s personality</p>
                <div className="mt-2 grid gap-1">
                  {(Object.keys(PERSONALITY_LABEL) as Personality[]).map((key) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => {
                        setPrefs({ personality: key });
                        setMenuOpen(false);
                        say(pokeLine(key, name, 1));
                      }}
                      className={`rounded-lg px-2.5 py-1.5 text-left text-xs font-semibold transition ${prefs.personality === key ? "bg-[#4b5bdc] text-white" : "hover:bg-[#eef0ff]"}`}
                    >
                      {PERSONALITY_LABEL[key]}
                    </button>
                  ))}
                </div>
                <div className="mt-2 grid gap-1 border-t border-[#e4e8ff] pt-2">
                  <button
                    type="button"
                    onClick={() => setPrefs({ quiet: !prefs.quiet })}
                    className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-semibold transition hover:bg-[#eef0ff]"
                  >
                    {prefs.quiet ? <SpeakerSimpleHigh size={14} /> : <SpeakerSimpleSlash size={14} />}
                    {prefs.quiet ? "Let Hoot talk again" : "Quiet mode (only when clicked)"}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      setLine(null);
                      setPrefs({ hidden: true });
                    }}
                    className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-semibold transition hover:bg-[#eef0ff]"
                  >
                    <EyeSlash size={14} /> Hide Hoot
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* the owl */}
        <button
          ref={owlRef}
          type="button"
          onClick={onOwlClick}
          className="cursor-pointer rounded-3xl outline-none focus-visible:ring-4 focus-visible:ring-white/50"
          aria-label="Hoot, your campus buddy. Click to talk."
        >
          <Owl part={part} talking={talking} waving={waving} mood={mood} look={look} bounceKey={bounceKey} size={size} />
        </button>
      </div>
    </div>
  );
}
