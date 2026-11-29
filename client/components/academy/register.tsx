/**
 * The class register look shared by Attendance Monitoring and Class Calendar
 * (styles: "Class register" in global.css). A class day is a small mark like
 * a box on a paper class record; a status is a stamp.
 */
import { formatShort, weekdayShort } from "@/lib/attendance-report";

export type RegState = "taken" | "extra" | "missed" | "noclass" | "pending" | "upcoming" | "before";

/** Plain words for each mark, used in keys and tooltips. */
export const REG_WORDS: Record<RegState, { label: string; help: string }> = {
  taken: { label: "Taken", help: "Attendance was saved for this class day." },
  extra: { label: "Extra class", help: "Attendance was saved on a day the class doesn't usually meet." },
  missed: { label: "Missed", help: "The class day passed and no attendance was saved." },
  pending: { label: "Waiting", help: "The class has started today; attendance isn't saved yet." },
  noclass: { label: "No class", help: "Cancelled by the instructor, or a holiday or class suspension. Not counted." },
  upcoming: { label: "Later", help: "This class day hasn't come yet." },
  before: { label: "Not added yet", help: "The class wasn't in the system yet on this day." },
};

export function RegMark({ state, size = 12, title, className = "" }: { state: RegState; size?: number; title?: string; className?: string }) {
  return <span className={`reg-mark is-${state} ${className}`} style={{ width: size, height: size, borderRadius: Math.max(2, Math.round(size / 4)) }} title={title} aria-hidden={title ? undefined : true} />;
}

type Day = { date: string; state: RegState; present?: number; late?: number; absent?: number };

const dayTitle = (d: Day) => {
  const marks = (d.present ?? 0) + (d.late ?? 0) + (d.absent ?? 0);
  const extra = (d.state === "taken" || d.state === "extra") && marks ? `, ${(d.present ?? 0) + (d.late ?? 0)} of ${marks} present` : "";
  return `${weekdayShort(d.date)} ${formatShort(d.date)}: ${REG_WORDS[d.state].label}${extra}`;
};

/**
 * A row of register marks, oldest on the left. With `limit`, only the most
 * recent days show and the rest are counted ("12 earlier").
 */
export function RegisterStrip({ days, limit, size = 12, gap = 3, wrap = false }: { days: Day[]; limit?: number; size?: number; gap?: number; wrap?: boolean }) {
  const shown = limit && days.length > limit ? days.slice(-limit) : days;
  const hidden = days.length - shown.length;
  if (days.length === 0) return <span className="text-xs reg-muted">No class days yet</span>;
  return (
    <span className={`inline-flex items-center ${wrap ? "flex-wrap" : ""}`} style={{ gap }} role="img" aria-label={`${days.length} class days so far`}>
      {hidden > 0 && <span className="mr-1 whitespace-nowrap text-[11px] tabular-nums reg-muted">{hidden} earlier</span>}
      {shown.map((d) => <RegMark key={d.date} state={d.state} size={size} title={dayTitle(d)} />)}
    </span>
  );
}

export type StampTone = "missed" | "taken" | "wait" | "off" | "extra";

export function Stamp({ tone, children, className = "" }: { tone: StampTone; children: React.ReactNode; className?: string }) {
  return <span className={`reg-stamp is-${tone} ${className}`}>{children}</span>;
}

/** The key: which mark means what. Tooltips carry the full sentence. */
export function RegisterKey({ states, className = "" }: { states: RegState[]; className?: string }) {
  return (
    <ul className={`flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs reg-ink-2 ${className}`} aria-label="What the marks mean">
      {states.map((s) => (
        <li key={s} className="inline-flex items-center gap-1.5" title={REG_WORDS[s].help}>
          <RegMark state={s} size={12} />
          {REG_WORDS[s].label}
        </li>
      ))}
    </ul>
  );
}
