import { useEffect, useMemo, useState } from "react";
import { CaretLeft, CaretRight, DownloadSimple, MagnifyingGlass, X } from "@phosphor-icons/react";
import type { AcademySnapshot } from "@/lib/academic";
import type { StudentRecord } from "@/lib/admin-data";
import { absenceRulesUpdatedEvent, formatDay, formatShort, readAbsenceRules, STANDING_TEXT, type StandingLevel } from "@/lib/attendance-report";
import { computeStandings, type StudentStanding } from "@/lib/student-standing";
import { downloadCsv, toCsv } from "@/lib/attendance-overview";
import { Stamp } from "@/components/academy/register";
import { hueFor } from "@/components/academy/ui";

const LEVEL_STYLE: Record<StandingLevel, string> = {
  limit: "bg-[#fdecea] text-[#b42318]",
  warning: "bg-[#fff4e0] text-[#9a6700]",
  ok: "bg-[#e9f6ee] text-[#1f7a45]",
  none: "bg-[#f1f2f6] text-[#6b7194]",
};

const MONO_RING: Record<StandingLevel, string> = { limit: "#e0675f", warning: "#e0a526", ok: "#cfe9d9", none: "#e3e5ef" };

/** Initials in a circle; the ring color tells the standing at a glance. */
export function Monogram({ name, level, size = 34 }: { name: string; level: StandingLevel; size?: number }) {
  const parts = name.replace(",", " ").split(/\s+/).filter(Boolean);
  const initials = ((parts[1]?.[0] ?? "") + (parts[0]?.[0] ?? "")).toUpperCase() || "?";
  return (
    <span className="grid shrink-0 place-items-center rounded-full bg-[#f2f3f9] font-display text-[11px] font-extrabold text-[#3c4266]" style={{ width: size, height: size, boxShadow: `0 0 0 2.5px ${MONO_RING[level]}` }} aria-hidden>
      {initials}
    </span>
  );
}

/** One thin bar split into present / late / absent, with the counts under it. */
export function MarkBar({ present, late, absent }: { present: number; late: number; absent: number }) {
  const total = present + late + absent;
  const w = (n: number) => (total ? `${(n / total) * 100}%` : "0%");
  return (
    <div className="min-w-[150px]">
      <div className="flex h-2 overflow-hidden rounded-full bg-[#eef0f6]">
        <span style={{ width: w(present) }} className="bg-[#2f9e5b]" />
        <span style={{ width: w(late) }} className="bg-[#e0a526]" />
        <span style={{ width: w(absent) }} className="bg-[#d9534f]" />
      </div>
      <div className="mt-1 flex gap-3 text-[11px] tabular-nums text-[#6b7194]">
        <span><b className="text-[#1f7a45]">{present}</b> P</span>
        <span><b className="text-[#9a6700]">{late}</b> L</span>
        <span><b className={absent ? "text-[#b42318]" : ""}>{absent}</b> A</span>
      </div>
    </div>
  );
}

/** Only students who need action get a stamp; the rest is quiet text. */
function Standing({ level, note }: { level: StandingLevel; note?: string }) {
  if (level === "limit" || level === "warning") {
    return (
      <span className="block min-w-0">
        <Stamp tone={level === "limit" ? "missed" : "wait"}>{level === "limit" ? "Reached the limit" : "Close to the limit"}</Stamp>
        {note && <span className="mt-1.5 block truncate text-xs reg-muted" title={note}>{note}</span>}
      </span>
    );
  }
  return <span className="text-[13px] reg-muted">{level === "ok" ? "Good standing" : "No records yet"}</span>;
}

/** Big percentage, then the plain counts. Absences are the number that matters. */
function Tally({ present, late, absent, rate, level }: { present: number; late: number; absent: number; rate: number; level: StandingLevel }) {
  const marks = present + late + absent;
  if (!marks) return <span className="text-[13px] reg-muted">No attendance yet</span>;
  return (
    <span className="flex items-baseline gap-3">
      <b className="font-head w-[58px] shrink-0 text-right text-lg font-extrabold tabular-nums reg-ink">{rate}%</b>
      <span className="text-[13px] tabular-nums reg-ink-2">
        {present} present, {late} late,{" "}
        <b style={{ color: level === "limit" ? "var(--reg-missed)" : level === "warning" ? "var(--reg-wait)" : undefined }} className={absent ? "reg-ink" : "font-normal"}>{absent} absent</b>
      </span>
    </span>
  );
}

export function StandingPill({ level }: { level: StandingLevel }) {
  return <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ${LEVEL_STYLE[level]}`}>{STANDING_TEXT[level]}</span>;
}

type Row = StudentRecord & { uuid: string; standing: StudentStanding | null; subjectCodes: string[] };

const PAGE_SIZES = [25, 50, 100];

export function useAbsenceRules() {
  const [rules, setRules] = useState(readAbsenceRules);
  useEffect(() => {
    const on = () => setRules(readAbsenceRules());
    window.addEventListener(absenceRulesUpdatedEvent, on);
    return () => window.removeEventListener(absenceRulesUpdatedEvent, on);
  }, []);
  return rules;
}

/**
 * Students page built for big lists: search, filters that only offer values
 * that exist, sorting, page size, export of exactly what is shown, and a
 * side panel with every subject's absences.
 */
export default function StudentsDirectory({ snapshot, records, today }: { snapshot: AcademySnapshot; records: StudentRecord[]; today: string }) {
  const rules = useAbsenceRules();
  const directory = useMemo(() => new Map(snapshot.directory.map((d) => [d.id, d])), [snapshot]);
  const standings = useMemo(() => computeStandings(snapshot, today, rules, directory), [snapshot, today, rules, directory]);
  const uuidByNumber = useMemo(() => new Map(snapshot.students.map((s) => [s.student_number, s.id])), [snapshot]);

  const rows: Row[] = useMemo(
    () =>
      records.map((r) => {
        const uuid = uuidByNumber.get(r.studentId) ?? "";
        const standing = standings.get(uuid) ?? null;
        return { ...r, uuid, standing, subjectCodes: standing?.subjects.map((s) => s.subjectCode) ?? [] };
      }),
    [records, uuidByNumber, standings]
  );

  const [q, setQ] = useState("");
  const [program, setProgram] = useState("");
  const [year, setYear] = useState("");
  const [set, setSet] = useState("");
  const [subject, setSubject] = useState("");
  const [level, setLevel] = useState<StandingLevel | "">("");
  const [sort, setSort] = useState("name");
  const [size, setSize] = useState(25);
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<Row | null>(null);

  const options = (values: string[]) => [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const programs = options(rows.map((r) => r.program));
  const years = options(rows.map((r) => r.year));
  const sets = options(rows.filter((r) => !year || r.year === year).map((r) => r.set));
  const subjects = options(rows.flatMap((r) => r.subjectCodes));

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const out = rows.filter(
      (r) =>
        (!needle || `${r.name} ${r.studentId}`.toLowerCase().includes(needle)) &&
        (!program || r.program === program) &&
        (!year || r.year === year) &&
        (!set || r.set === set) &&
        (!subject || r.subjectCodes.includes(subject)) &&
        (!level || (r.standing?.level ?? "none") === level)
    );
    const rank: Record<StandingLevel, number> = { limit: 0, warning: 1, ok: 2, none: 3 };
    out.sort((a, b) => {
      if (sort === "absences") return b.absent - a.absent || a.name.localeCompare(b.name);
      if (sort === "rate") return (a.present + a.late + a.absent ? a.attendanceRate : 101) - (b.present + b.late + b.absent ? b.attendanceRate : 101) || a.name.localeCompare(b.name);
      if (sort === "standing") return rank[a.standing?.level ?? "none"] - rank[b.standing?.level ?? "none"] || b.absent - a.absent;
      if (sort === "id") return a.studentId.localeCompare(b.studentId, undefined, { numeric: true });
      return a.name.localeCompare(b.name);
    });
    return out;
  }, [rows, q, program, year, set, subject, level, sort]);

  useEffect(() => setPage(1), [q, program, year, set, subject, level, sort, size]);
  const pages = Math.max(1, Math.ceil(filtered.length / size));
  const current = Math.min(page, pages);
  const shown = filtered.slice((current - 1) * size, current * size);

  const counts = useMemo(() => {
    const c: Record<StandingLevel, number> = { limit: 0, warning: 0, ok: 0, none: 0 };
    for (const r of rows) c[r.standing?.level ?? "none"] += 1;
    return c;
  }, [rows]);

  const exportCsv = () => {
    downloadCsv(
      `students-${today}.csv`,
      toCsv(
        ["Student ID", "Name", "Program", "Year", "Set", "Subjects", "Present", "Late", "Absent", "Attendance %", "Standing", "Reason"],
        filtered.map((r) => [
          r.studentId,
          r.name,
          r.program,
          r.year,
          r.set,
          r.subjectCodes.join("; "),
          r.present,
          r.late,
          r.absent,
          r.present + r.late + r.absent ? `${r.attendanceRate}%` : "—",
          STANDING_TEXT[r.standing?.level ?? "none"],
          r.standing?.note ?? "",
        ])
      )
    );
  };

  const select = "h-10 rounded-xl border border-[#e4e0d9] bg-white px-3 text-[13px] font-medium text-[#1b1f3b] outline-none focus:border-[#3f51c5]";
  const anyFilter = q || program || year || set || subject || level;

  return (
    <div className="mt-6">
      <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Absence standing">
        {([
          ["", "Everyone", rows.length],
          ["limit", "Reached the limit", counts.limit],
          ["warning", "Close to the limit", counts.warning],
          ["ok", "Good standing", counts.ok],
          ["none", "No records yet", counts.none],
        ] as Array<[StandingLevel | "", string, number]>).map(([value, label, n]) => {
          const on = level === value;
          const alert = value === "limit" && n > 0;
          return (
            <button
              key={label}
              role="tab"
              aria-selected={on}
              onClick={() => setLevel(value)}
              className={`flex h-10 items-center gap-2 rounded-full px-4 text-[13px] font-semibold transition ${on ? "bg-[#1b1f3b] text-white" : "reg-ink-2 hover:bg-[#f4f2ee]"}`}
            >
              {label}
              <span className={`tabular-nums ${on ? "opacity-70" : alert ? "" : "reg-muted"}`} style={!on && alert ? { color: "var(--reg-missed)" } : undefined}>{n}</span>
            </button>
          );
        })}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <label className="flex h-10 min-w-[220px] flex-1 items-center gap-2 rounded-xl border border-[#e4e0d9] bg-white px-3 text-[#a19c94] focus-within:border-[#3f51c5]">
          <MagnifyingGlass size={15} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a name or student ID" className="w-full bg-transparent text-sm text-[#1b1f3b] outline-none placeholder:text-[#b3aea6]" aria-label="Search students" />
        </label>
        {programs.length > 0 && (
          <select value={program} onChange={(e) => setProgram(e.target.value)} className={select} aria-label="Program">
            <option value="">All programs</option>
            {programs.map((p) => <option key={p}>{p}</option>)}
          </select>
        )}
        <select value={year} onChange={(e) => { setYear(e.target.value); setSet(""); }} className={select} aria-label="Year level">
          <option value="">All years</option>
          {years.map((p) => <option key={p}>{p}</option>)}
        </select>
        <select value={set} onChange={(e) => setSet(e.target.value)} className={select} aria-label="Set">
          <option value="">All sets</option>
          {sets.map((p) => <option key={p} value={p}>Set {p}</option>)}
        </select>
        <select value={subject} onChange={(e) => setSubject(e.target.value)} className={select} aria-label="Subject">
          <option value="">All subjects</option>
          {subjects.map((p) => <option key={p}>{p}</option>)}
        </select>
        <select value={sort} onChange={(e) => setSort(e.target.value)} className={select} aria-label="Sort">
          <option value="name">Sort: Name A–Z</option>
          <option value="id">Sort: Student ID</option>
          <option value="standing">Sort: Needs action first</option>
          <option value="absences">Sort: Most absences</option>
          <option value="rate">Sort: Lowest attendance</option>
        </select>
        {anyFilter && (
          <button onClick={() => { setQ(""); setProgram(""); setYear(""); setSet(""); setSubject(""); setLevel(""); }} className="text-xs font-semibold text-[#3f51c5]">
            Clear
          </button>
        )}
        <button onClick={exportCsv} className="btn btn-secondary ml-auto">
          <DownloadSimple size={15} /> Download {filtered.length} {filtered.length === 1 ? "student" : "students"}
        </button>
      </div>

      <div className="reg-sheet mt-4 overflow-hidden">
        <div className="max-h-[64vh] overflow-auto">
          <table className="w-full min-w-[920px] border-separate border-spacing-0 text-left">
            <thead className="sticky top-0 z-10" style={{ background: "var(--reg-sheet)" }}>
              <tr>
                <th className="reg-th border-b px-5 py-3 font-semibold reg-muted reg-rule">Student</th>
                <th className="reg-th border-b px-3 py-3 font-semibold reg-muted reg-rule">Class</th>
                <th className="reg-th border-b px-3 py-3 font-semibold reg-muted reg-rule">Subjects</th>
                <th className="reg-th border-b px-3 py-3 font-semibold reg-muted reg-rule">Attendance</th>
                <th className="reg-th border-b px-5 py-3 font-semibold reg-muted reg-rule">Absence standing</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.studentId} onClick={() => setOpen(r)} onKeyDown={(e) => { if (e.key === "Enter") setOpen(r); }} tabIndex={0} className="cursor-pointer transition hover:bg-[#fbfaf8] focus-visible:bg-[#fbfaf8] focus-visible:outline-none">
                  <td className="border-b px-5 py-3 reg-rule">
                    <span className="flex items-center gap-3">
                      <Monogram name={r.name} level={r.standing?.level ?? "none"} size={38} />
                      <span className="min-w-0">
                        <b className="block truncate text-[15px] reg-ink">{r.name}</b>
                        <span className="block text-xs reg-muted">{r.studentId}{r.program ? `, ${r.program}` : ""}</span>
                      </span>
                    </span>
                  </td>
                  <td className="border-b px-3 text-[13px] reg-ink-2 reg-rule">{[r.year, r.set ? `Set ${r.set}` : ""].filter(Boolean).join(", ") || "—"}</td>
                  <td className="border-b px-3 reg-rule">
                    <span className="flex max-w-[200px] flex-wrap gap-x-2.5 gap-y-0.5 text-[13px] font-bold" title={r.subjectCodes.join(", ")}>
                      {r.subjectCodes.length ? r.subjectCodes.map((code) => <span key={code} style={{ color: hueFor(code).ink }}>{code}</span>) : <span className="font-normal reg-muted">None</span>}
                    </span>
                  </td>
                  <td className="border-b px-3 reg-rule">
                    <Tally present={r.present} late={r.late} absent={r.absent} rate={r.attendanceRate} level={r.standing?.level ?? "none"} />
                  </td>
                  <td className="max-w-[300px] border-b px-5 py-3 reg-rule">
                    <Standing level={r.standing?.level ?? "none"} note={r.standing?.level === "limit" || r.standing?.level === "warning" ? r.standing.note : undefined} />
                  </td>
                </tr>
              ))}
              {shown.length === 0 && (
                <tr>
                  <td colSpan={5} className="p-12 text-center">
                    <p className="font-head text-lg font-bold reg-ink">{rows.length === 0 ? "No students yet" : "No student matches"}</p>
                    <p className="mt-1 text-sm reg-muted">{rows.length === 0 ? "Students appear here once they are enrolled in a class." : "Try another name, or clear the filters."}</p>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-[13px] reg-ink-2">
          <span>
            {filtered.length === 0 ? "0" : `${(current - 1) * size + 1}–${Math.min(current * size, filtered.length)}`} of {filtered.length} students
          </span>
          <div className="flex items-center gap-2">
            <select value={size} onChange={(e) => setSize(Number(e.target.value))} className={select} aria-label="Rows per page">
              {PAGE_SIZES.map((n) => <option key={n} value={n}>{n} per page</option>)}
            </select>
            <button onClick={() => setPage(current - 1)} disabled={current <= 1} className="btn btn-quiet btn-sm" aria-label="Previous page"><CaretLeft size={15} /></button>
            <span className="tabular-nums">Page {current} of {pages}</span>
            <button onClick={() => setPage(current + 1)} disabled={current >= pages} className="btn btn-quiet btn-sm" aria-label="Next page"><CaretRight size={15} /></button>
          </div>
        </div>
      </div>

      {open && <StudentPanel row={open} onClose={() => setOpen(null)} rulesText={`${rules.maxAbsences} absences or ${rules.maxConsecutive} in a row`} />}
    </div>
  );
}

const MARK_LOOK: Record<string, { letter: string; color: string; wash: string }> = {
  Present: { letter: "P", color: "var(--reg-taken)", wash: "var(--reg-taken-wash)" },
  Late: { letter: "L", color: "var(--reg-wait)", wash: "var(--reg-wait-wash)" },
  Absent: { letter: "A", color: "var(--reg-missed)", wash: "var(--reg-missed-wash)" },
};

export function StudentPanel({ row, onClose, rulesText }: { row: Row | (StudentRecord & { standing: StudentStanding | null }); onClose: () => void; rulesText: string }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const marks = row.present + row.late + row.absent;
  const level = row.standing?.level ?? "none";
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-[#0f1430]/40" onClick={onClose}>
      <div className="flex h-full w-full max-w-xl flex-col shadow-2xl motion-safe:animate-[slideInRight_.22s_ease-out]" style={{ background: "var(--reg-sheet)" }} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={`${row.name} attendance`}>
        <div className="border-b px-6 pb-5 pt-6 reg-rule">
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-center gap-4">
              <Monogram name={row.name} level={level} size={52} />
              <div className="min-w-0">
                <h2 className="font-head truncate text-[22px] font-extrabold leading-tight reg-ink">{row.name}</h2>
                <p className="text-[13px] reg-muted">{[row.studentId, row.program, row.year, row.set ? `Set ${row.set}` : ""].filter(Boolean).join(", ")}</p>
              </div>
            </div>
            <button onClick={onClose} className="grid h-9 w-9 shrink-0 place-items-center rounded-full reg-muted hover:bg-[#f4f2ee]" aria-label="Close"><X size={18} /></button>
          </div>
          <div className="mt-4"><Standing level={level} note={row.standing?.note} /></div>
          <div className="mt-4 grid grid-cols-4 gap-2">
            {(["Present", "Late", "Absent"] as const).map((k) => (
              <div key={k} className="rounded-2xl px-3 py-2" style={{ background: MARK_LOOK[k].wash, color: MARK_LOOK[k].color }}>
                <span className="font-head block text-2xl font-extrabold leading-none tabular-nums">{k === "Present" ? row.present : k === "Late" ? row.late : row.absent}</span>
                <span className="text-xs font-semibold">{k.toLowerCase()}</span>
              </div>
            ))}
            <div className="rounded-2xl px-3 py-2 reg-well">
              <span className="font-head block text-2xl font-extrabold leading-none tabular-nums reg-ink">{marks ? `${row.attendanceRate}%` : "–"}</span>
              <span className="text-xs font-semibold reg-muted">attended</span>
            </div>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto px-6 py-5">
          <p className="text-xs reg-muted">Absence limit in each subject: {rulesText}.</p>
          {(row.standing?.subjects ?? []).length === 0 && <p className="mt-4 text-sm reg-muted">Not enrolled in any class.</p>}
          <div className="mt-3 space-y-3">
            {(row.standing?.subjects ?? []).map((s) => (
              <section key={s.classId} className="rounded-2xl px-4 py-4 reg-well" style={{ boxShadow: `inset 4px 0 0 ${hueFor(s.subjectCode).ink}` }}>
                <div className="flex flex-wrap items-start justify-between gap-2 pl-1">
                  <div className="min-w-0">
                    <h3 className="font-head text-[15px] font-bold reg-ink"><span style={{ color: hueFor(s.subjectCode).ink }}>{s.subjectCode}</span> {s.subjectName}</h3>
                    <p className="text-xs reg-muted">{s.section}{s.instructorName ? `, ${s.instructorName}` : ", no instructor yet"}</p>
                  </div>
                  {(s.standing.level === "limit" || s.standing.level === "warning") && (
                    <Stamp tone={s.standing.level === "limit" ? "missed" : "wait"}>{s.standing.level === "limit" ? "Reached the limit" : "Close to the limit"}</Stamp>
                  )}
                </div>
                <p className="mt-2 pl-1 text-[13px] tabular-nums reg-ink-2">
                  {s.present} present, {s.late} late,{" "}
                  <b style={{ color: s.standing.level === "limit" ? "var(--reg-missed)" : s.standing.level === "warning" ? "var(--reg-wait)" : undefined }}>{s.absent} absent</b>
                  {s.rate !== null && <>, {s.rate}% attended</>}
                  {(s.standing.level === "limit" || s.standing.level === "warning") && <span className="reg-muted">. {s.standing.note}</span>}
                </p>
                {s.marks.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-1.5 pl-1" aria-label="Attendance by date">
                    {s.marks.map((m) => {
                      const look = MARK_LOOK[m.status];
                      return (
                        <span key={m.date} title={`${formatDay(m.date)}: ${m.status}`} className="flex flex-col items-center gap-0.5">
                          <span className="grid h-6 w-6 place-items-center rounded-md text-[11px] font-extrabold" style={look ? { background: look.wash, color: look.color } : undefined}>{look?.letter ?? "–"}</span>
                          <span className="text-[9px] tabular-nums reg-muted">{formatShort(m.date).split(" ")[1]}</span>
                        </span>
                      );
                    })}
                  </div>
                )}
              </section>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
