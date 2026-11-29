import { useMemo, useState } from "react";
import { toast } from "sonner";
import { DownloadSimple } from "@phosphor-icons/react";
import { GlyphFlag, GlyphLetter } from "@/components/glyphs";
import type { AcademySnapshot } from "@/lib/academic";
import type { StudentRecord } from "@/lib/admin-data";
import { STANDING_TEXT } from "@/lib/attendance-report";
import { computeStandings, type SubjectStanding } from "@/lib/student-standing";
import { downloadCsv, toCsv } from "@/lib/attendance-overview";
import { sendMail } from "@/lib/direct-mail";
import { Monogram, StudentPanel, useAbsenceRules } from "@/pages/admin/StudentsDirectory";
import { formatShort } from "@/lib/attendance-report";

type Item = SubjectStanding & { studentId: string; studentNumber: string; studentName: string; year: string; set: string };

/**
 * Attendance Risk: one row per student per subject that is at or near the
 * absence limit. Uses absence counts (not %), so a student is not flagged
 * after just one or two classes.
 */
export default function AbsenceWatch({ snapshot, records, today }: { snapshot: AcademySnapshot; records: StudentRecord[]; today: string }) {
  const rules = useAbsenceRules();
  const directory = useMemo(() => new Map(snapshot.directory.map((d) => [d.id, d])), [snapshot]);
  const standings = useMemo(() => computeStandings(snapshot, today, rules, directory), [snapshot, today, rules, directory]);
  const studentByUuid = useMemo(() => new Map(snapshot.students.map((s) => [s.id, s])), [snapshot]);
  const recordByNumber = useMemo(() => new Map(records.map((r) => [r.studentId, r])), [records]);

  const items: Item[] = useMemo(() => {
    const out: Item[] = [];
    for (const st of standings.values()) {
      const student = studentByUuid.get(st.studentId);
      if (!student) continue;
      const rec = recordByNumber.get(student.student_number);
      for (const s of st.subjects) {
        if (s.standing.level !== "limit" && s.standing.level !== "warning") continue;
        out.push({ ...s, studentId: st.studentId, studentNumber: student.student_number, studentName: student.full_name, year: rec?.year ?? "", set: rec?.set ?? "" });
      }
    }
    return out.sort((a, b) => (a.standing.level === b.standing.level ? b.absent - a.absent || a.studentName.localeCompare(b.studentName) : a.standing.level === "limit" ? -1 : 1));
  }, [standings, studentByUuid, recordByNumber]);

  const [level, setLevel] = useState<"" | "limit" | "warning">("");
  const [subject, setSubject] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const subjects = [...new Set(items.map((i) => i.subjectCode))].sort();
  const shown = items.filter((i) => (!level || i.standing.level === level) && (!subject || i.subjectCode === subject));
  const limitCount = items.filter((i) => i.standing.level === "limit").length;
  const warnCount = items.length - limitCount;

  const [sent, setSent] = useState<Set<string>>(new Set());
  const tell = async (i: Item) => {
    if (!i.instructorId) return toast.error("This class has no instructor yet.");
    const lines = [
      `Good day${i.instructorName ? `, ${i.instructorName}` : ""}.`,
      "",
      `${i.studentName} (${i.studentNumber}) in ${i.subjectCode} ${i.subjectName} — ${i.section}:`,
      `${i.standing.note}.`,
      `Present ${i.present} · Late ${i.late} · Absent ${i.absent}${i.standing.longestRun > 1 ? ` · ${i.standing.longestRun} absences in a row at most` : ""}.`,
      "",
      i.standing.level === "limit"
        ? "The student has reached the absence limit. Please talk to the student and tell the department office what you decide."
        : "One more absence reaches the limit. Please remind the student.",
    ];
    const res = await sendMail({
      to: i.instructorId,
      subject: `${i.standing.level === "limit" ? "Absence limit reached" : "Absence warning"}: ${i.studentName} (${i.subjectCode})`,
      body: lines.join("\n"),
    });
    if (res.ok) {
      setSent((cur) => new Set(cur).add(`${i.studentId}-${i.classId}`));
      toast.success(`Mail sent to ${i.instructorName || "the instructor"}. They will also get a notification to check their mail.`);
    } else toast.error(res.error || "Couldn't send the mail.");
  };

  const exportCsv = () =>
    downloadCsv(
      `absence-watch-${today}.csv`,
      toCsv(
        ["Student ID", "Name", "Year", "Set", "Subject", "Section", "Instructor", "Absent", "Longest run", "Present", "Late", "Standing", "Reason"],
        shown.map((i) => [i.studentNumber, i.studentName, i.year, i.set, i.subjectCode, i.section, i.instructorName, i.absent, i.standing.longestRun, i.present, i.late, STANDING_TEXT[i.standing.level], i.standing.note])
      )
    );

  const openRow = open ? (() => {
    const st = standings.get(open);
    const student = studentByUuid.get(open);
    const rec = student ? recordByNumber.get(student.student_number) : undefined;
    return rec ? { ...rec, standing: st ?? null } : null;
  })() : null;

  const card = (i: Item) => {
    const limit = i.standing.level === "limit";
    const key = `${i.studentId}-${i.classId}`;
    return (
      <li key={key} className={`rounded-2xl border bg-white p-4 ${limit ? "border-[#f3d0cc]" : "border-[#f1dfb6]"}`}>
        <div className="flex items-start gap-3">
          <Monogram name={i.studentName} level={i.standing.level} size={40} />
          <div className="min-w-0 flex-1">
            <button onClick={() => setOpen(i.studentId)} className="block max-w-full truncate text-left text-sm font-bold text-[#1d2148] hover:underline">{i.studentName}</button>
            <p className="truncate text-[11px] text-[#8b90ad]">{i.studentNumber} · {i.subjectCode} {i.section}</p>
          </div>
          <span className={`shrink-0 rounded-xl px-2.5 py-1 text-center ${limit ? "bg-[#fdecea] text-[#b42318]" : "bg-[#fff4e0] text-[#9a6700]"}`}>
            <b className="block font-display text-lg leading-none tabular-nums">{i.absent}</b>
            <span className="text-[9px] font-bold uppercase tracking-wider">absent</span>
          </span>
        </div>
        <div className="mt-3 flex flex-wrap gap-1" aria-label="Attendance by date">
          {i.marks.map((m) => (
            <span key={m.date} title={`${formatShort(m.date)}: ${m.status}`} className={`h-3.5 w-3.5 rounded-[4px] ${m.status === "Absent" ? "bg-[#d9534f]" : m.status === "Late" ? "bg-[#e0a526]" : "bg-[#cfe9d9]"}`} />
          ))}
        </div>
        <p className={`mt-2 text-xs font-semibold ${limit ? "text-[#b42318]" : "text-[#9a6700]"}`}>{i.standing.note}</p>
        <div className="mt-3 flex items-center justify-between gap-2 border-t border-[#f3f1ec] pt-3">
          <span className="truncate text-[11px] text-[#6b7194]">{i.instructorName || "No instructor yet"}</span>
          <button onClick={() => tell(i)} disabled={!i.instructorId || sent.has(key)} className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-[#1d2148] px-3 py-1.5 text-[11px] font-bold text-white disabled:bg-[#e9ebf3] disabled:text-[#6b7194]">
            <GlyphLetter size={15} color="currentColor" tint="#8ea2ff" /> {sent.has(key) ? "Mail sent" : "Mail instructor"}
          </button>
        </div>
      </li>
    );
  };
  const limitList = shown.filter((i) => i.standing.level === "limit");
  const warnList = shown.filter((i) => i.standing.level === "warning");

  return (
    <div className="mt-6">
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-[#e3e5ef] bg-white p-2.5">
        <span className="px-2 text-xs text-[#6b7194]">Rule: <b className="text-[#1d2148]">{rules.maxAbsences} absences</b> or <b className="text-[#1d2148]">{rules.maxConsecutive} in a row</b> in one subject. Saved classes only.</span>
        <div className="ml-auto flex flex-wrap gap-2">
          {([["", "All"], ["limit", "Reached limit"], ["warning", "Warning"]] as const).map(([v, l]) => (
            <button key={l} onClick={() => setLevel(v)} className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${level === v ? "border-[#1d2148] bg-[#1d2148] text-white" : "border-[#e3e5ef] bg-white text-[#3c4266]"}`}>{l}</button>
          ))}
          <select value={subject} onChange={(e) => setSubject(e.target.value)} className="rounded-lg border border-[#e3e5ef] bg-white px-2.5 py-2 text-xs" aria-label="Subject">
            <option value="">All subjects</option>
            {subjects.map((s) => <option key={s}>{s}</option>)}
          </select>
          <button onClick={exportCsv} disabled={shown.length === 0} className="inline-flex items-center gap-1.5 rounded-lg border border-[#e3e5ef] bg-white px-3 py-2 text-xs font-semibold disabled:opacity-40"><DownloadSimple size={14} /> Export</button>
        </div>
      </div>

      {shown.length === 0 ? (
        <div className="mt-4 rounded-2xl border border-[#d6eadc] bg-[#f3faf5] p-10 text-center">
          <GlyphFlag size={40} color="#1f7a45" />
          <p className="mt-2 text-sm font-bold text-[#1f7a45]">{items.length === 0 ? "No student is near the absence limit." : "Nothing matches these filters."}</p>
        </div>
      ) : (
        <div className="mt-4 grid gap-5 lg:grid-cols-2">
          {[
            { title: "Reached the limit", note: "May be dropped. Talk to the student.", list: limitList, color: "#b42318", count: limitCount },
            { title: "One absence away", note: "Remind the student before the next class.", list: warnList, color: "#9a6700", count: warnCount },
          ].map((col) => (
            <section key={col.title}>
              <div className="mb-2 flex items-baseline justify-between px-1">
                <h2 className="font-display text-base font-extrabold" style={{ color: col.color }}>{col.title} <span className="tabular-nums">· {col.list.length}</span></h2>
                <span className="text-[11px] text-[#8b90ad]">{col.note}</span>
              </div>
              {col.list.length === 0 ? (
                <p className="rounded-2xl border border-dashed border-[#e3e5ef] p-6 text-center text-xs text-[#8b90ad]">None</p>
              ) : (
                <ul className="space-y-3">{col.list.map(card)}</ul>
              )}
            </section>
          ))}
        </div>
      )}
      {openRow && <StudentPanel row={openRow} onClose={() => setOpen(null)} rulesText={`${rules.maxAbsences} absences or ${rules.maxConsecutive} in a row`} />}
    </div>
  );
}
