import { useMemo, useState } from "react";
import { CaretLeft, CaretRight } from "@phosphor-icons/react";
import {
  formatDay,
  formatShort,
  periodLabel,
  spanLabel,
  TERM_LABEL,
  TERM_WEEKS,
  TERMS,
  toKey,
  weekdayShort,
  weekRange,
  type ReportPeriod,
  type Term,
  type TermWindow,
} from "@/lib/attendance-report";

type Kind = ReportPeriod["kind"];

const DATE_KINDS: Array<{ kind: Kind; label: string }> = [
  { kind: "date", label: "One date" },
  { kind: "week", label: "One week" },
  { kind: "month", label: "One month" },
  { kind: "range", label: "From – to" },
  { kind: "dates", label: "Pick dates" },
];

function shiftDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return toKey(new Date(y, m - 1, d + days));
}

/** State for a period choice. `heldDates` feeds the "Pick dates" list. */
export function usePeriod(start: string, initial: Kind = "week", initialTerm: Term = "prelim") {
  const [kind, setKindRaw] = useState<Kind>(initial);
  const [term, setTermRaw] = useState<Term>(initialTerm);
  const [termFrom, setTermFrom] = useState("");
  const [termTo, setTermTo] = useState("");
  const [date, setDate] = useState(start);
  const [month, setMonth] = useState(start.slice(0, 7));
  const [from, setFrom] = useState(() => weekRange(start).from);
  const [to, setTo] = useState(start);
  const [picked, setPicked] = useState<string[]>([]);
  const period: ReportPeriod = useMemo(() => {
    switch (kind) {
      case "term":
        return { kind, term, ...(termFrom ? { from: termFrom } : {}), ...(termTo ? { to: termTo } : {}) };
      case "date":
      case "week":
        return { kind, date };
      case "month":
        return { kind, month };
      case "range":
        return { kind, from, to };
      case "dates":
        return { kind, dates: picked };
      default:
        return { kind: "all" };
    }
  }, [kind, term, termFrom, termTo, date, month, from, to, picked]);
  const setTerm = (t: Term) => {
    setKindRaw("term");
    setTermRaw(t);
    setTermFrom("");
    setTermTo("");
  };
  const setKind = (k: Kind) => setKindRaw(k);
  return { period, kind, setKind, term, setTerm, termFrom, setTermFrom, termTo, setTermTo, date, setDate, month, setMonth, from, setFrom, to, setTo, picked, setPicked };
}

export type PeriodState = ReturnType<typeof usePeriod>;

function Chip({ on, onClick, children, dark }: { on: boolean; onClick: () => void; children: React.ReactNode; dark: string }) {
  return (
    <button
      role="tab"
      aria-selected={on}
      onClick={onClick}
      style={on ? { background: dark, borderColor: dark } : undefined}
      className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition motion-safe:active:scale-[0.97] ${on ? "text-white shadow-sm" : "border-[#e5e2dc] bg-white text-[#57534e] hover:border-[#cfc6ba]"}`}
    >
      {children}
    </button>
  );
}

export default function PeriodPicker({
  state,
  today,
  heldDates,
  dark = "#1d2433",
  showTerms = true,
  termWindows,
  allLabel = "Whole semester",
}: {
  state: PeriodState;
  today: string;
  heldDates: string[];
  dark?: string;
  /** Prelim / Midterm / Finals chips (hidden when more than one semester is in view). */
  showTerms?: boolean;
  /** Automatic grading-period dates of the chosen class; undefined for many classes. */
  termWindows?: TermWindow[] | null;
  allLabel?: string;
}) {
  const { kind, setKind, term, setTerm, termFrom, setTermFrom, termTo, setTermTo, date, setDate, month, setMonth, from, setFrom, to, setTo, picked, setPicked, period } = state;
  const input = "rounded-lg border border-[#e5e2dc] bg-white px-2.5 py-2 text-xs font-semibold";
  const auto = termWindows?.find((w) => w.term === term) ?? null;
  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {showTerms && (
          <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Grading period">
            <span className="text-[11px] font-semibold text-[#8c877f]">Grading period</span>
            {TERMS.map((t) => (
              <Chip key={t} dark={dark} on={kind === "term" && term === t} onClick={() => setTerm(t)}>
                {TERM_LABEL[t]}
              </Chip>
            ))}
            <Chip dark={dark} on={kind === "all"} onClick={() => setKind("all")}>
              {allLabel}
            </Chip>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Dates">
          <span className="text-[11px] font-semibold text-[#8c877f]">{showTerms ? "Or by date" : "Period"}</span>
          {!showTerms && (
            <Chip dark={dark} on={kind === "all"} onClick={() => setKind("all")}>
              {allLabel}
            </Chip>
          )}
          {DATE_KINDS.map((k) => (
            <Chip key={k.kind} dark={dark} on={kind === k.kind} onClick={() => setKind(k.kind)}>
              {k.label}
            </Chip>
          ))}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-[#57534e]">
        {kind === "term" && (
          <>
            <span className="font-semibold">
              {termWindows === undefined
                ? `${TERM_LABEL[term]}: each class counts from its own first meeting`
                : auto
                  ? `${TERM_LABEL[term]}: ${auto.to ? spanLabel(auto.from, auto.to) : `${formatDay(auto.from)} to the end of the semester`}`
                  : `${TERM_LABEL[term]}: no classes recorded yet`}
            </span>
            <span className="text-[#8c877f]">
              ({term === "finals" ? `week ${TERM_WEEKS * 2 + 1} to the end` : term === "midterm" ? `weeks ${TERM_WEEKS + 1} to ${TERM_WEEKS * 2}` : `weeks 1 to ${TERM_WEEKS}`}, counted from the first class)
            </span>
            <span className="ml-1 inline-flex flex-wrap items-center gap-2">
              <span className="text-[#8c877f]">Different exam dates?</span>
              <input type="date" value={termFrom} onChange={(e) => setTermFrom(e.target.value)} className={input} aria-label={`${TERM_LABEL[term]} starts`} />
              <span>to</span>
              <input type="date" value={termTo} min={termFrom || undefined} onChange={(e) => setTermTo(e.target.value)} className={input} aria-label={`${TERM_LABEL[term]} ends`} />
              {(termFrom || termTo) && (
                <button onClick={() => { setTermFrom(""); setTermTo(""); }} className="font-semibold text-[#3f51c5] hover:underline">
                  Use automatic dates
                </button>
              )}
            </span>
          </>
        )}
        {kind === "date" && <input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} className={input} aria-label="Date" />}
        {kind === "week" && (
          <>
            <button onClick={() => setDate(shiftDays(date, -7))} className="rounded-lg border border-[#e5e2dc] bg-white p-2" aria-label="Previous week"><CaretLeft size={14} /></button>
            <input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} className={input} aria-label="Any day in the week" />
            <button onClick={() => setDate(shiftDays(date, 7) > today ? today : shiftDays(date, 7))} className="rounded-lg border border-[#e5e2dc] bg-white p-2" aria-label="Next week"><CaretRight size={14} /></button>
            <span className="font-semibold">{periodLabel(period)}</span>
          </>
        )}
        {kind === "month" && <input type="month" value={month} max={today.slice(0, 7)} onChange={(e) => setMonth(e.target.value)} className={input} aria-label="Month" />}
        {kind === "range" && (
          <>
            <input type="date" value={from} max={today} onChange={(e) => setFrom(e.target.value)} className={input} aria-label="From" />
            <span>to</span>
            <input type="date" value={to} max={today} onChange={(e) => setTo(e.target.value)} className={input} aria-label="To" />
          </>
        )}
        {kind === "dates" &&
          (heldDates.length === 0 ? (
            <span className="text-[#8c877f]">No classes recorded yet.</span>
          ) : (
            <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto">
              {heldDates.map((d) => {
                const on = picked.includes(d);
                return (
                  <button
                    key={d}
                    onClick={() => setPicked((cur) => (on ? cur.filter((x) => x !== d) : [...cur, d]))}
                    className={`rounded-md border px-2 py-1 text-[11px] font-semibold ${on ? "border-[#3f51c5] bg-[#eef0ff] text-[#3241b8]" : "border-[#e5e2dc] bg-white text-[#57534e]"}`}
                    aria-pressed={on}
                  >
                    {weekdayShort(d)} {formatShort(d)}
                  </button>
                );
              })}
            </div>
          ))}
        {kind === "all" && <span className="text-[#8c877f]">Every class recorded so far in the {allLabel.replace(/^Whole /, "")}.</span>}
      </div>
    </div>
  );
}
