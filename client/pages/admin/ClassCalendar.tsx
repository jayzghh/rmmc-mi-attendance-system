import { useEffect, useMemo, useState } from "react";
import { MotionConfig } from "framer-motion";
import { CaretLeft, CaretRight, DownloadSimple, MagnifyingGlass, UserCircleDashed, X } from "@phosphor-icons/react";
import { normalizeStatus, type AcademySnapshot } from "@/lib/academic";
import { formatDay, formatShort, toKey, weekdayShort } from "@/lib/attendance-report";
import { buildCalendar, weekDates, weekdaysOf, type CalendarCell, type CalendarRow } from "@/lib/class-calendar";
import { downloadCsv, toCsv } from "@/lib/attendance-overview";
import { useClosedOn } from "@/lib/school-calendar";
import Segmented from "@/components/academy/Segmented";
import { SubjectMark, hueFor } from "@/components/academy/ui";
import { REG_WORDS, RegMark } from "@/components/academy/register";
import { Avatar } from "@/components/profile/ProfileView";
import { usePeople } from "@/lib/usePeople";

const NO_INSTRUCTOR = "__none__";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function shift(date: string, days: number) {
  const [y, m, d] = date.split("-").map(Number);
  return toKey(new Date(y, m - 1, d + days));
}

const words = (c: CalendarCell) => (c.state === "none" ? "" : REG_WORDS[c.state].label);

/**
 * Admin "Class Calendar": every class against every day of a week, like a
 * page of a register. Each row shows the class and its instructor; a taken day opens the
 * list of who was present, late or absent.
 */
export default function ClassCalendar({ snapshot, today }: { snapshot: AcademySnapshot; today: string }) {
  const sundayClasses = useMemo(() => snapshot.classes.some((c) => weekdaysOf(c.day).includes(0)), [snapshot]);
  const [anchor, setAnchor] = useState(today);
  const [showSunday, setShowSunday] = useState(sundayClasses);
  const [view, setView] = useState<"all" | "attention">("all");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<{ row: CalendarRow; cell: CalendarCell } | null>(null);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(t);
  }, []);

  const dates = useMemo(() => weekDates(anchor, showSunday ? 7 : 6), [anchor, showSunday]);
  const closedOn = useClosedOn();
  const all = useMemo(() => buildCalendar(snapshot, dates, now, closedOn), [snapshot, dates, now, closedOn]);
  const people = usePeople();
  const peopleById = useMemo(() => new Map((people.data ?? []).map((p) => [p.id, p])), [people.data]);
  const photoOf = (id: string | null, name: string) => (id ? peopleById.get(id) : undefined) ?? { full_name: name, username: null, email: null, avatar_url: null };
  const [who, setWho] = useState<string | null>(null);
  const keyOf = (r: CalendarRow) => (r.instructorId && r.instructorName ? r.instructorId : NO_INSTRUCTOR);
  const needsAttention = (r: CalendarRow) => r.cells.some((c) => c.state === "missed" || c.state === "pending");
  const rows = all.filter(
    (r) =>
      (!query.trim() || `${r.subjectCode} ${r.subjectName} ${r.section} ${r.instructorName}`.toLowerCase().includes(query.trim().toLowerCase())) &&
      (view === "all" || needsAttention(r)) &&
      (!who || keyOf(r) === who)
  );
  // Every instructor once, alphabetically; classes without one last.
  const instructors = useMemo(() => {
    const m = new Map<string, { key: string; id: string | null; name: string; count: number }>();
    for (const r of all) {
      const key = keyOf(r);
      const e = m.get(key) ?? { key, id: key === NO_INSTRUCTOR ? null : key, name: key === NO_INSTRUCTOR ? "No instructor" : r.instructorName, count: 0 };
      e.count += 1;
      m.set(key, e);
    }
    return [...m.values()].sort((a, b) => (a.key === NO_INSTRUCTOR ? 1 : b.key === NO_INSTRUCTOR ? -1 : a.name.localeCompare(b.name)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all]);
  // One row per class: sorted by instructor (as the photo filter is), then subject.
  const ordered = instructors.flatMap((i) => rows.filter((r) => keyOf(r) === i.key));
  const thisWeek = weekDates(today, 7);
  const isThisWeek = thisWeek.includes(dates[0]);
  const weekName = isThisWeek ? "This week" : dates[0] === shift(thisWeek[0], -7) ? "Last week" : dates[0] === shift(thisWeek[0], 7) ? "Next week" : "Week of";
  const attention = all.filter(needsAttention).length;

  const exportWeek = () =>
    downloadCsv(
      `class-calendar-${dates[0]}.csv`,
      toCsv(
        ["Subject", "Section", "Instructor", "Schedule", ...dates.map((d) => `${weekdayShort(d)} ${formatShort(d)}`)],
        all.map((r) => [r.subjectCode, r.section, r.instructorName, r.schedule, ...r.cells.map((c) => (c.state === "taken" || c.state === "extra" ? `${words(c)} (${c.present + c.late} of ${c.present + c.late + c.absent} present)` : words(c)))])
      )
    );

  return (
    <MotionConfig reducedMotion="user">
      <div className="mt-7 space-y-4">
        {/* The week */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="reg-sheet flex items-center gap-1 !rounded-[18px] p-1.5">
            <button onClick={() => setAnchor(shift(anchor, -7))} className="grid h-10 w-10 place-items-center rounded-xl reg-ink-2 hover:bg-[#f4f2ee]" aria-label="Previous week"><CaretLeft size={18} weight="bold" /></button>
            <div className="min-w-[200px] px-2 text-center">
              <p className="text-xs font-semibold reg-muted">{weekName}</p>
              <p className="font-head text-[19px] font-extrabold leading-tight reg-ink">{formatShort(dates[0])} – {formatDay(dates[dates.length - 1])}</p>
            </div>
            <button onClick={() => setAnchor(shift(anchor, 7))} className="grid h-10 w-10 place-items-center rounded-xl reg-ink-2 hover:bg-[#f4f2ee]" aria-label="Next week"><CaretRight size={18} weight="bold" /></button>
          </div>
          {!isThisWeek && <button onClick={() => setAnchor(today)} className="btn btn-secondary">Back to this week</button>}
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <label className="flex h-10 cursor-pointer items-center gap-2 rounded-xl px-3 text-sm reg-ink-2 hover:bg-[#f4f2ee]">
              <input type="checkbox" checked={showSunday} onChange={(e) => setShowSunday(e.target.checked)} className="h-4 w-4 accent-[#3f51c5]" /> Include Sunday
            </label>
            <button onClick={exportWeek} className="btn btn-secondary"><DownloadSimple size={16} /> Download this week</button>
          </div>
        </div>

        {/* Narrow it down */}
        <div className="flex flex-wrap items-center gap-2">
          <Segmented<"all" | "attention">
            label="Show"
            value={view}
            onChange={setView}
            options={[["all", `All classes (${all.length})`], ["attention", `Needs a look (${attention})`]]}
          />
          <label className="flex h-10 min-w-[220px] flex-1 items-center gap-2 rounded-xl border border-[#e4e0d9] bg-white px-3 text-[#a19c94] focus-within:border-[#3f51c5] sm:max-w-[340px]">
            <MagnifyingGlass size={15} />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a subject, section or instructor" className="w-full bg-transparent text-sm text-[#1b1f3b] outline-none placeholder:text-[#a19c94]" aria-label="Search classes" />
            {query && <button onClick={() => setQuery("")} aria-label="Clear search" className="text-[#a19c94] hover:text-[#1b1f3b]"><X size={14} /></button>}
          </label>
        </div>

        {instructors.length > 1 && (
          <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1" role="group" aria-label="Show one instructor">
            <button
              onClick={() => setWho(null)}
              aria-pressed={!who}
              className={`flex h-11 shrink-0 items-center rounded-full px-4 text-sm font-semibold transition ${!who ? "bg-[#1b1f3b] text-white" : "reg-ink-2 hover:bg-[#f4f2ee]"}`}
            >
              Everyone
            </button>
            {instructors.map((i) => {
              const on = who === i.key;
              return (
                <button
                  key={i.key}
                  onClick={() => setWho(on ? null : i.key)}
                  aria-pressed={on}
                  title={`${i.name}, ${i.count} ${i.count === 1 ? "class" : "classes"}`}
                  className={`flex h-11 shrink-0 items-center gap-2 rounded-full py-1 pl-1 pr-3.5 text-sm transition ${on ? "bg-[#eef0fc] reg-ink shadow-[inset_0_0_0_1.5px_#3f51c5]" : "reg-ink-2 hover:bg-[#f4f2ee]"}`}
                >
                  {i.id ? <Avatar person={photoOf(i.id, i.name)} size={34} /> : <span className="grid h-[34px] w-[34px] place-items-center rounded-full reg-well reg-muted"><UserCircleDashed size={20} weight="duotone" /></span>}
                  <span className="max-w-[140px] truncate font-semibold">{i.name.split(" ")[0]}</span>
                  <span className="text-xs tabular-nums reg-muted">{i.count}</span>
                </button>
              );
            })}
          </div>
        )}

        {/* The register page */}
        <div className="reg-sheet overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[880px] table-fixed border-separate border-spacing-0 text-left">
              <thead>
                <tr>
                  <th className="sticky left-0 z-10 w-[168px] border-b px-4 pb-3 sm:w-[260px] sm:px-5 pt-4 align-bottom font-semibold reg-th reg-muted reg-rule" style={{ background: "var(--reg-sheet)" }}>Class</th>
                  {dates.map((d) => {
                    const [y, m, day] = d.split("-").map(Number);
                    const isToday = d === today;
                    return (
                      <th key={d} className={`border-b px-1.5 pb-3 pt-4 text-center font-normal reg-th reg-rule ${isToday ? "reg-today-col" : ""}`}>
                        <span className={`mx-auto flex w-[62px] flex-col items-center rounded-2xl py-1.5 ${isToday ? "bg-[#3f51c5] text-white" : "reg-ink"}`}>
                          <span className={`text-xs font-semibold ${isToday ? "" : "reg-muted"}`}>{isToday ? "Today" : weekdayShort(d)}</span>
                          <span className="font-head text-[24px] font-extrabold leading-none">{day}</span>
                          <span className={`text-[11px] ${isToday ? "opacity-80" : "reg-muted"}`}>{MONTHS[(m || 1) - 1]}{y !== Number(today.slice(0, 4)) ? ` ${y}` : ""}</span>
                        </span>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {ordered.map((r, n) => (
                  <tr key={r.classId}>
                    <td className={`sticky left-0 z-10 px-3 py-1.5 sm:px-5 ${n > 0 ? "border-t reg-rule" : ""}`} style={{ background: "var(--reg-sheet)" }}>
                      <div className="flex items-center gap-3">
                        <span className="h-11 w-[5px] shrink-0 rounded-full" style={{ background: hueFor(r.subjectCode).ink }} aria-hidden />
                        <div className="min-w-0">
                          <p className="truncate text-sm reg-ink"><b>{r.subjectCode}</b> <span className="reg-ink-2">{r.section}</span></p>
                          <p className="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs reg-ink-2">
                            {r.instructorName ? (
                              <>
                                <Avatar person={photoOf(r.instructorId, r.instructorName)} size={18} />
                                <span className="truncate font-semibold">{r.instructorName}</span>
                              </>
                            ) : (
                              <span className="font-semibold" style={{ color: "var(--reg-wait)" }}>No instructor yet</span>
                            )}
                          </p>
                          <p className="truncate text-[11px] reg-muted">{r.schedule || "No schedule yet"}</p>
                        </div>
                      </div>
                    </td>
                    {r.cells.map((c) => (
                      <td key={c.date} className={`px-1 py-1.5 ${n > 0 ? "border-t reg-rule" : ""} ${c.date === today ? "reg-today-col" : ""}`}>
                        <DayCell cell={c} onOpen={() => setOpen({ row: r, cell: c })} />
                      </td>
                    ))}
                  </tr>
                ))}
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={dates.length + 1} className="px-6 py-14 text-center">
                      <p className="font-head text-lg font-bold reg-ink">{all.length === 0 ? "No classes yet" : view === "attention" ? "Nothing needs a look this week" : "No class matches"}</p>
                      <p className="mt-1 text-sm reg-muted">{all.length === 0 ? "Create classes under Classes / Subjects." : view === "attention" ? "Every class took attendance on its class days." : "Try another subject, section or instructor."}</p>
                    </td>
                  </tr>
                )}
                <tr><td colSpan={dates.length + 1} className="h-3" /></tr>
              </tbody>
            </table>
          </div>
        </div>
        <p className="px-1 text-xs reg-muted">Open a taken day to see who was present, late or absent. Hover any day for what it means.</p>

        {open && <DayPanel snapshot={snapshot} row={open.row} cell={open.cell} photo={open.row.instructorName ? photoOf(open.row.instructorId, open.row.instructorName) : null} onClose={() => setOpen(null)} />}
      </div>
    </MotionConfig>
  );
}

function DayCell({ cell: c, onOpen }: { cell: CalendarCell; onOpen: () => void }) {
  if (c.state === "none") {
    return (
      <div className="grid h-[54px] place-items-center" aria-label="Not a class day">
        <span className="h-1 w-1 rounded-full" style={{ background: "var(--reg-rule)" }} />
      </div>
    );
  }
  const help = `${formatDay(c.date)}: ${REG_WORDS[c.state].help}`;
  if (c.state === "taken" || c.state === "extra") {
    const marks = c.present + c.late + c.absent;
    return (
      <button onClick={onOpen} title={`${help} Open to see who was there.`} className={`reg-cell is-${c.state}`}>
        {marks ? (
          <span className="reg-num tabular-nums">{c.present + c.late}<span className="text-[12px] font-bold opacity-60">/{marks}</span></span>
        ) : (
          <span className="reg-num">Taken</span>
        )}
        <span className="text-[11px] font-semibold opacity-80">{c.state === "extra" ? "extra class" : marks ? "present" : "no marks"}</span>
      </button>
    );
  }
  return (
    <div title={help} className={`reg-cell is-${c.state}`}>
      <span className="flex items-center gap-1.5">
        {c.state === "pending" && <RegMark state="pending" size={10} />}
        {REG_WORDS[c.state].label}
      </span>
    </div>
  );
}

type PhotoPerson = { full_name: string | null; username: string | null; email: string | null; avatar_url: string | null };

const MARK_STYLE: Record<string, { letter: string; color: string; wash: string }> = {
  Present: { letter: "P", color: "var(--reg-taken)", wash: "var(--reg-taken-wash)" },
  Late: { letter: "L", color: "var(--reg-wait)", wash: "var(--reg-wait-wash)" },
  Absent: { letter: "A", color: "var(--reg-missed)", wash: "var(--reg-missed-wash)" },
};

function DayPanel({ snapshot, row, cell, photo, onClose }: { snapshot: AcademySnapshot; row: CalendarRow; cell: CalendarCell; photo: PhotoPerson | null; onClose: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  const roster = snapshot.rosters.get(row.classId) ?? [];
  const marks = new Map(snapshot.records.filter((r) => r.session_id === cell.sessionId).map((r) => [r.student_id, normalizeStatus(r.status)]));
  const order = { Absent: 0, Late: 1, Present: 2, Excused: 3 } as Record<string, number>;
  const list = [...roster].sort((a, b) => (order[marks.get(a.id) ?? "Present"] ?? 4) - (order[marks.get(b.id) ?? "Present"] ?? 4) || a.full_name.localeCompare(b.full_name));
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-[#0f1430]/40" onClick={onClose}>
      <div className="flex h-full w-full max-w-md flex-col shadow-2xl motion-safe:animate-[slideInRight_.22s_ease-out]" style={{ background: "var(--reg-sheet)" }} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={`${row.subjectCode} on ${formatDay(cell.date)}`}>
        <div className="border-b px-6 pb-5 pt-6 reg-rule" style={{ boxShadow: `inset 0 4px 0 ${hueFor(row.subjectCode).ink}` }}>
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 gap-3">
              <SubjectMark code={row.subjectCode} size={44} />
              <div className="min-w-0">
                <p className="text-sm reg-muted">{weekdayShort(cell.date)}, {formatDay(cell.date)}</p>
                <h2 className="font-head text-xl font-extrabold leading-tight reg-ink">{row.subjectCode} {row.section}</h2>
                {photo && (
                  <p className="mt-1.5 flex items-center gap-1.5 text-[13px] reg-ink-2"><Avatar person={photo} size={20} />{row.instructorName}</p>
                )}
              </div>
            </div>
            <button onClick={onClose} className="grid h-9 w-9 shrink-0 place-items-center rounded-full reg-muted hover:bg-[#f4f2ee]" aria-label="Close"><X size={18} /></button>
          </div>
          <div className="mt-4 grid grid-cols-3 gap-2">
            {(["Present", "Late", "Absent"] as const).map((k) => (
              <div key={k} className="rounded-2xl px-3 py-2" style={{ background: MARK_STYLE[k].wash, color: MARK_STYLE[k].color }}>
                <span className="font-head block text-2xl font-extrabold leading-none tabular-nums">{k === "Present" ? cell.present : k === "Late" ? cell.late : cell.absent}</span>
                <span className="text-xs font-semibold">{k.toLowerCase()}</span>
              </div>
            ))}
          </div>
        </div>
        <ul className="flex-1 overflow-y-auto px-3 py-2">
          {list.map((s, n) => {
            const m = marks.get(s.id);
            const look = m ? MARK_STYLE[m] : null;
            return (
              <li key={s.id} className="flex items-center gap-3 rounded-xl px-3 py-2 text-sm">
                <span className="w-5 text-right text-[11px] tabular-nums reg-muted">{n + 1}</span>
                <span className="min-w-0 flex-1 truncate font-semibold reg-ink">{s.full_name}</span>
                {look ? (
                  <span className="grid h-7 w-7 place-items-center rounded-lg text-xs font-extrabold" style={{ background: look.wash, color: look.color }} title={m}>{look.letter}</span>
                ) : (
                  <span className="text-xs reg-muted">Not marked</span>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
