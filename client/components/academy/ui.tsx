/**
 * Shared look for the class / subject / department screens.
 *
 * Idea: every subject gets its own steady colour (from its code), and every
 * class shows its meeting day on a small week strip, like a printed timetable.
 */
import type { ReactNode } from "react";

/**
 * Calm, readable hues. Each has a strong ink and a soft wash. They are CSS
 * variables with the light colour as fallback, so dark mode (dark-skin.css)
 * can swap in night versions without touching any screen.
 */
const HUES = [
  { ink: "var(--hue-0-ink, #3f51c5)", wash: "var(--hue-0-wash, #eef0fc)" }, // indigo
  { ink: "var(--hue-1-ink, #0e7c86)", wash: "var(--hue-1-wash, #e6f4f5)" }, // teal
  { ink: "var(--hue-2-ink, #7a4a9e)", wash: "var(--hue-2-wash, #f3edf8)" }, // plum
  { ink: "var(--hue-3-ink, #2f7d4f)", wash: "var(--hue-3-wash, #e9f4ed)" }, // forest
  { ink: "var(--hue-4-ink, #a8741a)", wash: "var(--hue-4-wash, #f8f1e3)" }, // ochre
  { ink: "var(--hue-5-ink, #b4533c)", wash: "var(--hue-5-wash, #f9ece8)" }, // brick
  { ink: "var(--hue-6-ink, #4a5f7a)", wash: "var(--hue-6-wash, #edf1f5)" }, // slate
  { ink: "var(--hue-7-ink, #b0466b)", wash: "var(--hue-7-wash, #f8ebf0)" }, // rose
] as const;

export type Hue = (typeof HUES)[number];

export function hueFor(key: string | null | undefined): Hue {
  const text = (key || "").trim().toUpperCase();
  let hash = 0;
  for (let i = 0; i < text.length; i++) hash = (hash * 31 + text.charCodeAt(i)) >>> 0;
  return HUES[hash % HUES.length];
}

/** Two to three letters that stand for a subject or department. */
export function monogram(value: string | null | undefined): string {
  const text = (value || "").trim();
  if (!text) return "?";
  let letters = text.replace(/[^A-Za-z0-9 ]/g, " ").split(/\s+/).filter(Boolean);
  // "BS Criminology" → "Criminology": the degree prefix says nothing.
  if (letters.length > 1 && /^(BS|BA|AB|BSED|BEED|MA|MS)$/i.test(letters[0])) letters = letters.slice(1);
  if (letters.length === 1 && /^[a-z]/.test(letters[0].slice(1))) return letters[0].slice(0, 2).toUpperCase();
  // "IT 101" → "IT", "BS Criminology" → "BC", "ITE" → "ITE"
  if (letters.length === 1) return letters[0].replace(/\d+/g, "").slice(0, 3).toUpperCase() || letters[0].slice(0, 3);
  // Subject codes: "IT 211" → "IT", "GE 104" → "GE"
  if (/^[A-Za-z]{2,4}$/.test(letters[0]) && letters.slice(1).every((w) => /^\d/.test(w))) return letters[0].toUpperCase();
  const alpha = letters.filter((w) => /[A-Za-z]/.test(w));
  return (alpha.length ? alpha : letters).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
}

export function SubjectMark({ code, size = 44, label }: { code: string; size?: number; label?: string }) {
  const hue = hueFor(code);
  return (
    <span
      aria-hidden
      className="grid shrink-0 place-items-center rounded-[14px] font-display font-extrabold tracking-tight"
      style={{ width: size, height: size, background: hue.wash, color: hue.ink, fontSize: Math.round(size * 0.32) }}
    >
      {label ?? monogram(code)}
    </span>
  );
}

const WEEK = [
  { key: "mon", short: "M", long: "Monday" },
  { key: "tue", short: "T", long: "Tuesday" },
  { key: "wed", short: "W", long: "Wednesday" },
  { key: "thu", short: "Th", long: "Thursday" },
  { key: "fri", short: "F", long: "Friday" },
  { key: "sat", short: "S", long: "Saturday" },
] as const;

/** Which weekdays a free-text day value covers ("Monday", "MWF", "Tue/Thu", "TTh"). */
export function meetingDays(day: string | null | undefined): Set<string> {
  const out = new Set<string>();
  const raw = (day || "").trim().toLowerCase();
  if (!raw) return out;
  const words = raw.split(/[\s,/&+-]+|and/).filter(Boolean);
  for (const w of words) {
    if (w.startsWith("mon")) out.add("mon");
    else if (w.startsWith("tue") || w === "tu") out.add("tue");
    else if (w.startsWith("wed")) out.add("wed");
    else if (w.startsWith("thu") || w === "th") out.add("thu");
    else if (w.startsWith("fri")) out.add("fri");
    else if (w.startsWith("sat")) out.add("sat");
  }
  if (out.size === 0) {
    // Compact codes like "MWF" or "TTh".
    const compact = raw.replace(/\s+/g, "");
    let i = 0;
    while (i < compact.length) {
      const two = compact.slice(i, i + 2);
      if (two === "th") { out.add("thu"); i += 2; continue; }
      const ch = compact[i];
      if (ch === "m") out.add("mon");
      else if (ch === "t") out.add("tue");
      else if (ch === "w") out.add("wed");
      else if (ch === "f") out.add("fri");
      else if (ch === "s") out.add("sat");
      i += 1;
    }
  }
  return out;
}

export { formatClock, timeRange, scheduleLine } from "@/lib/time-format";

/** The memorable bit: a tiny week strip with the meeting day lit in the subject's colour. */
export function WeekStrip({ day, hueKey, size = "sm" }: { day: string | null | undefined; hueKey: string; size?: "sm" | "md" }) {
  const days = meetingDays(day);
  const hue = hueFor(hueKey);
  const box = size === "md" ? "h-7 min-w-7 text-[11px]" : "h-5 min-w-5 text-[9.5px]";
  const label = days.size ? WEEK.filter((d) => days.has(d.key)).map((d) => d.long).join(", ") : "No meeting day set";
  return (
    <span className="inline-flex items-center gap-[3px]" role="img" aria-label={label} title={label}>
      {WEEK.map((d) => {
        const on = days.has(d.key);
        return (
          <span
            key={d.key}
            className={`grid place-items-center rounded-md px-1 font-bold ${box}`}
            style={on ? { background: hue.ink, color: "var(--hue-on, #fff)" } : { background: "#f1efeb", color: "#b9b4ab" }}
          >
            {d.short}
          </span>
        );
      })}
    </span>
  );
}

export function EmptyState({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-[#dcd7cf] bg-white px-6 py-12 text-center">
      <p className="font-display text-base font-bold text-[#1b1f3b]">{title}</p>
      <p className="mx-auto mt-1.5 max-w-md text-sm text-[#77736d]">{body}</p>
      {action && <div className="mt-5 flex justify-center">{action}</div>}
    </div>
  );
}

/** A small figure with its meaning underneath, used in summary lines. */
export function Figure({ value, label, tone }: { value: ReactNode; label: string; tone?: string }) {
  return (
    <div className="min-w-0">
      <strong className="block font-display text-2xl font-extrabold tabular-nums tracking-tight" style={tone ? { color: tone } : { color: "#1b1f3b" }}>
        {value}
      </strong>
      <span className="block text-xs text-[#77736d]">{label}</span>
    </div>
  );
}
