import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, MotionConfig, motion } from "framer-motion";
import { toast } from "sonner";
import {
  ArrowLeft,
  Buildings,
  CaretRight,
  ChalkboardTeacher,
  CheckSquare,
  FilePdf,
  FileXls,
  MagnifyingGlass,
  Printer,
  Square,
  Table,
  UserCircle,
} from "@phosphor-icons/react";
import type { AcademySnapshot, DbClass } from "@/lib/academic";
import { buildClassReport, buildTermReports, gradingWindows, periodSlug } from "@/lib/attendance-report";
import { printHtml, sheetsHtml } from "@/lib/report-print";
import { reportName } from "@/lib/report-name";
import { PAPER_LABEL, safeFileName, scheduleText, schoolYearText, semesterText, type Paper, type SheetDoc, type SheetMeta, type SheetOptions } from "@/lib/report-export";
import { cnLabel, scheduleLine } from "@/lib/time-format";
import PeriodPicker, { usePeriod } from "@/components/reports/PeriodPicker";
import Segmented from "@/components/academy/Segmented";
import { SubjectMark, hueFor } from "@/components/academy/ui";
import { spotlight } from "@/components/academy/spotlight";
import { Avatar } from "@/components/profile/ProfileView";
import { usePeople } from "@/lib/usePeople";
import { useAbsenceRules } from "@/pages/admin/StudentsDirectory";

type Kind = "class" | "instructor" | "department";

const TYPES: Array<{ kind: Kind; title: string; who: string; icon: typeof Table }> = [
  { kind: "class", title: "One class", who: "The attendance sheet of a single class, laid out like the paper class record.", icon: Table },
  { kind: "instructor", title: "One instructor", who: "Every class sheet of an instructor, together in one file.", icon: ChalkboardTeacher },
  { kind: "department", title: "Whole department", who: "Every class sheet in the department, ready to file.", icon: Buildings },
];

const NO_INSTRUCTOR = "none";
const EASE = [0.22, 1, 0.36, 1] as const;

type ClassInfo = {
  c: DbClass;
  id: string;
  code: string;
  name: string;
  cn: string;
  yearLevel: string;
  set: string;
  section: string;
  instructorId: string | null;
  instructor: string;
  ay: string;
  sem: string;
  /** For the screen: "Mon, 1:00 PM – 3:00 PM · RM 301". */
  schedule: string;
  students: number;
};

type InstructorGroup = { key: string; name: string; classes: ClassInfo[]; subjects: string[]; students: number };

/** Remembered in this browser so the program head and paper are typed once. */
function useRemembered(key: string, initial: string): [string, (v: string) => void] {
  const [value, setValue] = useState(() => {
    try {
      return localStorage.getItem(key) ?? initial;
    } catch {
      return initial;
    }
  });
  const set = (v: string) => {
    setValue(v);
    try {
      localStorage.setItem(key, v);
    } catch {
      /* storage blocked: the value lasts until the page closes */
    }
  };
  return [value, set];
}

export default function ReportCenter({ snapshot, today, departmentName }: { snapshot: AcademySnapshot; today: string; departmentName: string; adminName?: string }) {
  const rules = useAbsenceRules();
  const people = usePeople();
  const photoOf = useMemo(() => new Map((people.data ?? []).map((p) => [p.id, p.avatar_url ?? null])), [people.data]);
  const [kind, setKind] = useState<Kind>("class");
  const ps = usePeriod(today, "term");
  const period = ps.period;

  // ---------------------------------------------------------------- indexes
  const subjects = useMemo(() => new Map(snapshot.subjects.map((s) => [s.id, s])), [snapshot]);
  const directory = useMemo(() => new Map(snapshot.directory.map((d) => [d.id, d])), [snapshot]);
  const statusIndex = useMemo(() => {
    const m = new Map<string, string | null>();
    for (const r of snapshot.records) m.set(`${r.session_id}|${r.student_id}`, r.status);
    return m;
  }, [snapshot]);
  const sessionsByClass = useMemo(() => {
    const m = new Map<string, typeof snapshot.sessions>();
    for (const s of snapshot.sessions) m.set(s.class_id, [...(m.get(s.class_id) ?? []), s]);
    return m;
  }, [snapshot]);
  const cancelledByClass = useMemo(() => {
    const m = new Map<string, typeof snapshot.cancelledSessions>();
    for (const s of snapshot.cancelledSessions ?? []) m.set(s.class_id, [...(m.get(s.class_id) ?? []), s]);
    return m;
  }, [snapshot]);

  const classes = useMemo<ClassInfo[]>(
    () =>
      snapshot.classes
        .map((c) => {
          const sub = subjects.get(c.subject_id);
          const set = (c.set_name ?? "").trim();
          return {
            c,
            id: c.id,
            code: sub?.subject_code ?? "",
            name: sub?.subject_name ?? "",
            cn: c.cn ?? "",
            yearLevel: c.year_level ?? "",
            set,
            section: [c.year_level ?? "", set ? `Set ${set}` : ""].filter(Boolean).join(" "),
            instructorId: c.instructor_id ?? null,
            instructor: (c.instructor_id && directory.get(c.instructor_id)?.name) || "",
            ay: c.academic_year ?? "",
            sem: semesterText(c.semester) || "",
            schedule: scheduleLine({ day: c.day, startTime: c.start_time, endTime: c.end_time, room: c.room }),
            students: (snapshot.rosters.get(c.id) ?? []).length,
          };
        })
        .sort((a, b) => a.code.localeCompare(b.code) || a.section.localeCompare(b.section)),
    [snapshot, subjects, directory]
  );

  // ---------------------------------------------------------------- scope: school year + semester
  const lastHeld = useMemo(() => {
    const m = new Map<string, string>();
    for (const s of snapshot.sessions) {
      const d = s.attendance_date ?? "";
      if (d && d <= today && d > (m.get(s.class_id) ?? "")) m.set(s.class_id, d);
    }
    return m;
  }, [snapshot, today]);
  const years = useMemo(() => [...new Set(classes.map((x) => x.ay))].sort((a, b) => b.localeCompare(a)), [classes]);
  const initialScope = useMemo(() => {
    let best: ClassInfo | null = null;
    for (const x of classes) if (!best || (lastHeld.get(x.id) ?? "") > (lastHeld.get(best.id) ?? "")) best = x;
    if (best && lastHeld.get(best.id)) return { ay: best.ay, sem: best.sem || "1st Semester" };
    const ay = years[0] ?? "";
    const sems = classes.filter((x) => x.ay === ay).map((x) => x.sem);
    return { ay, sem: sems.includes("1st Semester") || sems.length === 0 ? "1st Semester" : sems[0] };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [ay, setAy] = useState(initialScope.ay);
  const [sem, setSem] = useState<string>(initialScope.sem);
  const wholeYear = sem === "all";
  const semOptions = useMemo(() => {
    const present = new Set(classes.filter((x) => x.ay === ay).map((x) => x.sem));
    const base: Array<[string, string]> = [["1st Semester", "1st semester"], ["2nd Semester", "2nd semester"]];
    for (const s of present) if (s && s !== "1st Semester" && s !== "2nd Semester") base.push([s, s]);
    return [...base, ["all", "Whole school year"]] as Array<[string, string]>;
  }, [classes, ay]);
  const scoped = useMemo(() => classes.filter((x) => x.ay === ay && (wholeYear || x.sem === sem)), [classes, ay, sem, wholeYear]);
  const scopeText = `${wholeYear ? "Whole school year" : semesterText(sem) || "Semester not set"}, AY ${schoolYearText(ay) || "not set"}`;

  // Grading periods belong to one semester: across a whole school year, only dates.
  useEffect(() => {
    if (wholeYear && ps.kind === "term") ps.setKind("all");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wholeYear]);

  // ---------------------------------------------------------------- navigation
  const [query, setQuery] = useState("");
  const [who, setWho] = useState<string | null>(null);
  const [classId, setClassId] = useState<string | null>(null);
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const searchRef = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    if (classId && !scoped.some((x) => x.id === classId)) setClassId(null);
  }, [scoped, classId]);
  // "/" jumps to search, like most dashboards.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.key === "/" && !(t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable))) {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const groups = useMemo<InstructorGroup[]>(() => {
    const m = new Map<string, InstructorGroup>();
    for (const x of scoped) {
      const key = x.instructorId ?? NO_INSTRUCTOR;
      const g = m.get(key) ?? { key, name: key === NO_INSTRUCTOR ? "No instructor yet" : x.instructor || "Unnamed instructor", classes: [], subjects: [], students: 0 };
      g.classes.push(x);
      if (!g.subjects.includes(x.code)) g.subjects.push(x.code);
      g.students += x.students;
      m.set(key, g);
    }
    return [...m.values()].sort((a, b) => (a.key === NO_INSTRUCTOR ? 1 : b.key === NO_INSTRUCTOR ? -1 : a.name.localeCompare(b.name)));
  }, [scoped]);
  const q = query.trim().toLowerCase();
  const matches = (x: ClassInfo) => !q || [x.code, x.name, x.cn, x.section, x.instructor].join(" ").toLowerCase().includes(q);
  const shownGroups = groups.filter((g) => !q || g.name.toLowerCase().includes(q) || g.classes.some(matches));
  const group = who ? groups.find((g) => g.key === who) ?? null : null;
  const picked = classId ? scoped.find((x) => x.id === classId) ?? null : null;

  // ---------------------------------------------------------------- sheet details (remembered)
  const deptKey = (departmentName || "department").toLowerCase().replace(/\s+/g, "-");
  const [programHead, setProgramHead] = useRemembered(`rmmc-program-head:${deptKey}`, "");
  const [paper, setPaper] = useRemembered("rmmc-report-paper", "letter");
  const [reportDate, setReportDate] = useState(today);
  const [adviser, setAdviser] = useState("");
  const [paperColumns, setPaperColumns] = useState(false);
  const options: SheetOptions = useMemo(() => ({ paper: (paper as Paper) in PAPER_LABEL ? (paper as Paper) : "letter", paperColumns }), [paper, paperColumns]);

  // ---------------------------------------------------------------- reports
  const inputFor = (id: string) => ({
    sessions: sessionsByClass.get(id) ?? [],
    cancelled: cancelledByClass.get(id) ?? [],
    // Reports list students "Last name, First name", sorted by last name.
    roster: (snapshot.rosters.get(id) ?? []).map((s) => ({ id: s.id, number: s.student_number, name: reportName(s.full_name) })),
    statusOf: (sid: string, stid: string) => statusIndex.get(`${sid}|${stid}`),
    today,
    rules,
  });
  const metaOf = (x: ClassInfo, withAdviser: boolean): SheetMeta => ({
    schoolYear: x.ay,
    semester: x.sem,
    subjectCode: x.code,
    subjectName: x.name,
    cn: x.cn,
    yearLevel: x.yearLevel,
    set: x.set,
    schedule: scheduleText({ day: x.c.day, startTime: x.c.start_time, endTime: x.c.end_time, room: x.c.room }),
    instructor: x.instructor || "",
    adviser: withAdviser ? adviser.trim() || undefined : undefined,
    department: departmentName || undefined,
    programHead: programHead.trim() || undefined,
    reportDate: reportDate || undefined,
  });
  const docFor = (x: ClassInfo, withAdviser: boolean): SheetDoc => {
    const input = inputFor(x.id);
    return { meta: metaOf(x, withAdviser), report: buildClassReport({ ...input, period }), terms: period.kind === "all" ? buildTermReports(input) : undefined };
  };

  /** Classes that can go into the file (one class, an instructor's, or all), with their report. */
  const candidates = useMemo(() => {
    const list = kind === "class" ? (picked ? [picked] : []) : kind === "instructor" ? group?.classes ?? [] : [...scoped].sort((a, b) => (a.instructor || "~").localeCompare(b.instructor || "~") || a.code.localeCompare(b.code) || a.section.localeCompare(b.section));
    return list.map((x) => ({ x, doc: docFor(x, kind === "class") }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, picked, group, scoped, period, rules, snapshot, adviser, programHead, reportDate, departmentName]);
  const docs = useMemo(() => candidates.filter(({ x, doc }) => doc.report.dates.length > 0 && !excluded.has(x.id)).map((c) => c.doc), [candidates, excluded]);
  const ready = kind === "class" ? !!picked : kind === "instructor" ? !!group : true;

  const pickedWindows = useMemo(() => {
    if (!picked) return null;
    const first = [...(sessionsByClass.get(picked.id) ?? []), ...(cancelledByClass.get(picked.id) ?? [])].map((s) => s.attendance_date ?? "").filter((d) => d && d <= today).sort()[0];
    return first ? gradingWindows(first) : null;
  }, [picked, sessionsByClass, cancelledByClass, today]);

  const previewHtml = useDeferredValue(useMemo(() => (docs.length ? sheetsHtml(docs, options, { preview: true }) : ""), [docs, options]));

  // ---------------------------------------------------------------- outputs
  const [busy, setBusy] = useState<"" | "pdf" | "excel">("");
  const fileBase = () => {
    const tail = [periodSlug(period), schoolYearText(ay), wholeYear ? "whole-year" : sem];
    if (kind === "class" && picked) return safeFileName(picked.code, picked.set ? `Set ${picked.set}` : "", picked.cn ? `CN ${picked.cn}` : "", ...tail);
    if (kind === "instructor" && group) return safeFileName(group.name, "attendance", ...tail);
    return safeFileName(departmentName || "department", "attendance", ...tail);
  };
  const guard = () => {
    if (docs.length) return true;
    toast.error(kind === "class" ? "No attendance was recorded for this class in this period. Pick another period." : "No class in this file has attendance in this period. Pick another period.");
    return false;
  };
  const downloadPdfFile = async () => {
    if (!guard()) return;
    setBusy("pdf");
    try {
      const { downloadPdf } = await import("@/lib/report-pdf");
      await downloadPdf(fileBase(), docs, options);
      toast.success("PDF downloaded.");
    } catch (err) {
      toast.error(err instanceof Error ? `Couldn't make the PDF: ${err.message}` : "Couldn't make the PDF.");
    } finally {
      setBusy("");
    }
  };
  const downloadExcelFile = async () => {
    if (!guard()) return;
    setBusy("excel");
    try {
      const { downloadExcel } = await import("@/lib/report-excel");
      await downloadExcel(fileBase(), docs, options);
      toast.success("Excel file downloaded.");
    } catch (err) {
      toast.error(err instanceof Error ? `Couldn't make the Excel file: ${err.message}` : "Couldn't make the Excel file.");
    } finally {
      setBusy("");
    }
  };
  const print = () => {
    if (!guard()) return;
    if (!printHtml(sheetsHtml(docs, options))) toast.error("Your browser blocked the new tab. Allow pop-ups for this site, then try again.");
  };

  const select = "h-10 rounded-xl border border-[#e3e5ef] bg-white px-3 text-xs font-semibold text-[#1d2148] outline-none focus:border-[#3f51c5]";
  const filtersOn = !!query || ay !== initialScope.ay || sem !== initialScope.sem;
  const step = kind === "class" ? (!group ? "who" : !picked ? "which" : "sheet") : kind === "instructor" ? (!group ? "who" : "sheet") : "sheet";

  return (
    <MotionConfig reducedMotion="user">
      <div className="mt-6 grid gap-5 xl:grid-cols-[260px_1fr]">
        <nav className="space-y-2" aria-label="Kind of report">
          {TYPES.map((t) => {
            const Icon = t.icon;
            const on = kind === t.kind;
            return (
              <button
                key={t.kind}
                onClick={() => { setKind(t.kind); setExcluded(new Set()); }}
                aria-current={on ? "true" : undefined}
                className={`flex w-full gap-3 rounded-2xl border p-4 text-left transition ${on ? "border-[#1d2148] bg-white shadow-[0_10px_26px_-18px_rgba(29,33,72,0.55)]" : "border-[#e3e5ef] bg-white/60 hover:border-[#c9cde0] hover:bg-white"}`}
              >
                <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl transition ${on ? "bg-[#1d2148] text-white" : "bg-[#eef0f8] text-[#3c4266]"}`}><Icon size={19} weight={on ? "fill" : "regular"} /></span>
                <span>
                  <b className="font-head block text-[15px] font-bold text-[#1d2148]">{t.title}</b>
                  <span className="mt-0.5 block text-xs leading-[1.45] text-[#6b7194]">{t.who}</span>
                </span>
              </button>
            );
          })}
        </nav>

        <section className="min-w-0 overflow-hidden rounded-2xl border border-[#e3e5ef] bg-white">
          <div className="flex flex-wrap items-center gap-2 border-b border-[#f0f1f6] p-4 sm:px-5">
            <select value={ay} onChange={(e) => { setAy(e.target.value); setClassId(null); }} className={select} aria-label="School year">
              {years.length === 0 && <option value="">No school year</option>}
              {years.map((y) => <option key={y} value={y}>AY {schoolYearText(y) || "not set"}</option>)}
            </select>
            <Segmented value={sem} options={semOptions} onChange={(v) => { setSem(v); setClassId(null); }} label="Semester" />
            <label className="flex h-10 min-w-[200px] flex-1 items-center gap-2 rounded-xl border border-[#e3e5ef] bg-white px-3 text-[#8b90ad] focus-within:border-[#3f51c5]">
              <MagnifyingGlass size={15} />
              <input ref={searchRef} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search instructors, subjects or CN" className="w-full bg-transparent text-sm text-[#1d2148] outline-none placeholder:text-[#8b90ad]" />
              <span className="kbd hidden sm:inline-grid" aria-hidden>/</span>
            </label>
            {filtersOn && (
              <button onClick={() => { setQuery(""); setAy(initialScope.ay); setSem(initialScope.sem); }} className="btn btn-quiet btn-sm">Reset filters</button>
            )}
          </div>

          <AnimatePresence mode="wait" initial={false}>
            <motion.div key={`${kind}-${step}-${who}-${classId}`} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.22, ease: EASE }}>
              {step === "who" && (
                <InstructorPicker
                  title={kind === "class" ? "Whose class is it?" : "Whose classes?"}
                  groups={shownGroups}
                  total={groups.length}
                  photoOf={photoOf}
                  scopeText={scopeText}
                  onPick={(key) => { setWho(key); setClassId(null); setExcluded(new Set()); }}
                />
              )}
              {step === "which" && group && (
                <ClassPicker group={group} photo={photoOf.get(group.key) ?? null} wholeYear={wholeYear} matches={matches} lastHeld={lastHeld} onBack={() => setWho(null)} onPick={(id) => setClassId(id)} />
              )}
              {step === "sheet" && ready && (
                <div>
                  <div className="border-b border-[#f0f1f6] p-5">
                    {kind === "class" && picked && group && (
                      <>
                        <button onClick={() => setClassId(null)} className="btn btn-quiet btn-sm -ml-2 mb-3"><ArrowLeft size={14} /> {group.key === NO_INSTRUCTOR ? "Classes without an instructor" : `${group.name.split(" ")[0]}'s classes`}</button>
                        <ReportInfo x={picked} photo={picked.instructorId ? photoOf.get(picked.instructorId) ?? null : null} />
                      </>
                    )}
                    {kind === "instructor" && group && (
                      <div className="flex flex-wrap items-center gap-3">
                        <button onClick={() => setWho(null)} className="btn btn-quiet btn-sm -ml-2"><ArrowLeft size={14} /> All instructors</button>
                        <span className="ml-auto" />
                        <InstructorBadge group={group} photo={photoOf.get(group.key) ?? null} />
                      </div>
                    )}
                    {kind === "department" && (
                      <div>
                        <h2 className="font-head text-xl font-bold text-[#1d2148]">{departmentName || "Department"}</h2>
                        <p className="mt-0.5 text-sm text-[#6b7194]">{scoped.length} {scoped.length === 1 ? "class" : "classes"} in {scopeText}, sorted by instructor.</p>
                      </div>
                    )}
                  </div>

                  <div>
                    <div className="min-w-0 border-b border-[#f0f1f6] p-5">
                      <SectionTitle n={1} title="Pick the period" />
                      <PeriodPicker
                        state={ps}
                        today={today}
                        dark="#1d2148"
                        showTerms={!wholeYear}
                        allLabel={wholeYear ? "Whole school year" : "Whole semester"}
                        termWindows={kind === "class" ? pickedWindows : undefined}
                        heldDates={[...new Set(candidates.flatMap(({ x }) => sessionsByClass.get(x.id) ?? []).map((s) => s.attendance_date ?? "").filter((d) => d && d <= today))].sort().reverse()}
                      />
                      {kind !== "class" && (
                        <ClassChecklist
                          rows={candidates}
                          excluded={excluded}
                          showInstructor={kind === "department"}
                          matches={matches}
                          onToggle={(id) => setExcluded((cur) => { const next = new Set(cur); if (next.has(id)) next.delete(id); else next.add(id); return next; })}
                          onAll={(on) => setExcluded(on ? new Set() : new Set(candidates.map(({ x }) => x.id)))}
                        />
                      )}
                    </div>
                    <div className="p-5">
                      <SectionTitle n={2} title="Fill in the sheet" />
                      <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-4">
                        <Field label="Date beside the signatures" hint={reportDate ? "Filled in automatically with today. Change it if needed." : "Left blank, so it can be written by hand."}>
                          <div className="flex gap-2">
                            <input type="date" value={reportDate} onChange={(e) => setReportDate(e.target.value)} className="h-10 min-w-0 flex-1 rounded-xl border border-[#e3e5ef] bg-white px-3 text-sm font-semibold text-[#1d2148] outline-none focus:border-[#3f51c5]" />
                            {reportDate ? (
                              <button onClick={() => setReportDate("")} className="btn btn-secondary btn-sm h-10">Leave blank</button>
                            ) : (
                              <button onClick={() => setReportDate(today)} className="btn btn-secondary btn-sm h-10">Use today</button>
                            )}
                          </div>
                        </Field>
                        <Field label="Program head" hint="Printed under “Noted by”. Saved for next time on this computer.">
                          <input value={programHead} onChange={(e) => setProgramHead(e.target.value)} placeholder="Full name, e.g. Maria L. Santos" className="h-10 w-full rounded-xl border border-[#e3e5ef] bg-white px-3 text-sm text-[#1d2148] outline-none placeholder:text-[#a0a4bd] focus:border-[#3f51c5]" />
                        </Field>
                        {kind === "class" && (
                          <Field label="Adviser" hint="Optional. Shown only when filled in.">
                            <input value={adviser} onChange={(e) => setAdviser(e.target.value)} placeholder="Full name" className="h-10 w-full rounded-xl border border-[#e3e5ef] bg-white px-3 text-sm text-[#1d2148] outline-none placeholder:text-[#a0a4bd] focus:border-[#3f51c5]" />
                          </Field>
                        )}
                        <Field label="Paper size">
                          <select value={options.paper} onChange={(e) => setPaper(e.target.value)} className={`${select} w-full`}>
                            {(Object.keys(PAPER_LABEL) as Paper[]).map((p) => <option key={p} value={p}>{PAPER_LABEL[p]}</option>)}
                          </select>
                        </Field>
                      </div>
                      <div className="mt-4">
                        <label className="flex cursor-pointer items-start gap-2.5 text-sm text-[#3c4266]">
                          <input type="checkbox" checked={paperColumns} onChange={(e) => setPaperColumns(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[#1d2148]" />
                          <span>Add blank SIGN, ASS., ACT., QUIZ and REC. columns <span className="block text-xs text-[#8b90ad]">Like the paper sheet, to write on after printing.</span></span>
                        </label>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 border-y border-[#f0f1f6] bg-[#f8f9fc] px-5 py-3.5">
                    <div className="min-w-0">
                      <p className="font-head text-base font-bold text-[#1d2148]">{docs.length === 0 ? "Nothing to export yet" : kind === "class" ? docs[0].report.label : `${docs.length} ${docs.length === 1 ? "sheet" : "sheets"} ready`}</p>
                      <p className="text-xs text-[#6b7194]">{docs.length === 0 ? "No attendance in this period. Try another grading period or dates." : `${scopeText}. Each class starts on its own page.`}</p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button onClick={() => void downloadPdfFile()} disabled={!!busy || docs.length === 0} className="btn btn-primary"><FilePdf size={17} weight="fill" /> {busy === "pdf" ? "Making PDF…" : "Download PDF"}</button>
                      <button onClick={() => void downloadExcelFile()} disabled={!!busy || docs.length === 0} className="btn btn-secondary"><FileXls size={17} weight="fill" className="text-[#1f7a45]" /> {busy === "excel" ? "Making Excel…" : "Download Excel"}</button>
                      <button onClick={print} disabled={docs.length === 0} className="btn btn-secondary"><Printer size={17} /> Print</button>
                    </div>
                  </div>

                  <div className="bg-[#ece9e3] p-3 sm:p-4">
                    {previewHtml ? (
                      <iframe title="Preview of the attendance sheet" srcDoc={previewHtml} sandbox="allow-scripts" className="h-[78vh] min-h-[520px] w-full rounded-xl border-0 bg-[#d9d6cf]" />
                    ) : (
                      <div className="grid h-60 place-items-center rounded-xl border border-dashed border-[#c9c3b9] text-center text-sm text-[#77736d]">
                        <p>The sheet appears here once the period has attendance.</p>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </motion.div>
          </AnimatePresence>
        </section>
      </div>
    </MotionConfig>
  );
}

function SectionTitle({ n, title }: { n: number; title: string }) {
  return (
    <h3 className="mb-3 flex items-center gap-2.5 text-sm font-semibold text-[#1d2148]">
      <span className="grid h-6 w-6 place-items-center rounded-full bg-[#1d2148] text-[11px] font-bold text-white">{n}</span>
      <span className="font-head text-[15px] font-bold">{title}</span>
    </h3>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="mb-1.5 text-[13px] font-semibold text-[#1d2148]">{label}</p>
      {children}
      {hint && <p className="mt-1 text-xs text-[#8b90ad]">{hint}</p>}
    </div>
  );
}

function personOf(name: string, photo: string | null) {
  return { full_name: name, username: null, email: null, avatar_url: photo };
}

function InstructorBadge({ group, photo }: { group: InstructorGroup; photo: string | null }) {
  return (
    <span className="flex min-w-0 items-center gap-3">
      {group.key === NO_INSTRUCTOR ? <span className="grid h-10 w-10 place-items-center rounded-full bg-[#f8f1e3] text-[#7a5410]"><UserCircle size={22} /></span> : <Avatar person={personOf(group.name, photo)} size={40} />}
      <span className="min-w-0">
        <b className="font-head block truncate text-[15px] text-[#1d2148]">{group.name}</b>
        <span className="text-xs text-[#6b7194]">{group.subjects.length} {group.subjects.length === 1 ? "subject" : "subjects"}, {group.classes.length} {group.classes.length === 1 ? "class" : "classes"}</span>
      </span>
    </span>
  );
}

/** Step 1: one card per instructor. */
function InstructorPicker({ title, groups, total, photoOf, scopeText, onPick }: { title: string; groups: InstructorGroup[]; total: number; photoOf: Map<string, string | null>; scopeText: string; onPick: (key: string) => void }) {
  return (
    <div className="p-5">
      <h2 className="font-head text-xl font-bold text-[#1d2148]">{title}</h2>
      <p className="mb-4 mt-0.5 text-sm text-[#6b7194]">
        {total === 0 ? `No classes in ${scopeText}. Pick another school year or semester above.` : `${total} ${total === 1 ? "instructor teaches" : "instructors teach"} in ${scopeText}.`}
      </p>
      {total > 0 && groups.length === 0 && <p className="rounded-xl bg-[#f8f9fc] p-6 text-center text-sm text-[#6b7194]">No instructor, subject or CN matches your search.</p>}
      <ul className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-3">
        {groups.map((g, i) => (
          <motion.li key={g.key} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, delay: Math.min(i, 8) * 0.035, ease: EASE }}>
            <button onClick={() => onPick(g.key)} onMouseMove={spotlight} className="spot-card lift-card group flex h-full w-full items-start gap-3 rounded-2xl border border-[#e3e5ef] bg-white p-4 text-left hover:border-[#c9cde8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3f51c5]">
              {g.key === NO_INSTRUCTOR ? <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-[#f8f1e3] text-[#7a5410]"><UserCircle size={26} /></span> : <Avatar person={personOf(g.name, photoOf.get(g.key) ?? null)} size={48} />}
              <span className="min-w-0 flex-1">
                <b className="font-head block truncate text-base text-[#1d2148]">{g.name}</b>
                <span className="mt-0.5 block text-xs text-[#6b7194]">{g.classes.length} {g.classes.length === 1 ? "class" : "classes"} · {g.students} students</span>
                <span className="mt-2.5 flex flex-wrap gap-1">
                  {g.subjects.slice(0, 5).map((code) => (
                    <span key={code} className="rounded-md px-1.5 py-0.5 text-[11px] font-semibold" style={{ background: hueFor(code).wash, color: hueFor(code).ink }}>{code || "No code"}</span>
                  ))}
                  {g.subjects.length > 5 && <span className="px-1 text-[11px] text-[#8b90ad]">+{g.subjects.length - 5} more</span>}
                </span>
              </span>
              <CaretRight size={16} className="mt-1 shrink-0 text-[#8b90ad] transition group-hover:translate-x-0.5 group-hover:text-[#1d2148]" />
            </button>
          </motion.li>
        ))}
      </ul>
    </div>
  );
}

/** Step 2: the instructor's classes, grouped by subject. */
function ClassPicker({ group, photo, wholeYear, matches, lastHeld, onBack, onPick }: { group: InstructorGroup; photo: string | null; wholeYear: boolean; matches: (x: ClassInfo) => boolean; lastHeld: Map<string, string>; onBack: () => void; onPick: (id: string) => void }) {
  const bySubject = useMemo(() => {
    const m = new Map<string, ClassInfo[]>();
    for (const x of group.classes) if (matches(x)) m.set(x.code + "|" + x.name, [...(m.get(x.code + "|" + x.name) ?? []), x]);
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [group, matches]);
  return (
    <div className="p-5">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <button onClick={onBack} className="btn btn-quiet btn-sm -ml-2"><ArrowLeft size={14} /> All instructors</button>
        <span className="ml-auto" />
        <InstructorBadge group={group} photo={photo} />
      </div>
      <h2 className="font-head text-xl font-bold text-[#1d2148]">Which class?</h2>
      <p className="mb-4 mt-0.5 text-sm text-[#6b7194]">Open a class to see its sheet and download it.</p>
      {bySubject.length === 0 && <p className="rounded-xl bg-[#f8f9fc] p-6 text-center text-sm text-[#6b7194]">No class matches your search.</p>}
      <div className="space-y-4">
        {bySubject.map(([key, list]) => (
          <section key={key} className="overflow-hidden rounded-2xl border border-[#e3e5ef]">
            <div className="flex items-center gap-3 border-b border-[#f0f1f6] bg-[#f8f9fc] px-4 py-3">
              <SubjectMark code={list[0].code} size={34} />
              <span className="min-w-0">
                <b className="font-head block truncate text-[15px] text-[#1d2148]">{list[0].name || list[0].code}</b>
                <span className="text-xs font-semibold" style={{ color: hueFor(list[0].code).ink }}>{list[0].code}</span>
              </span>
            </div>
            <ul className="divide-y divide-[#f0f1f6]">
              {list.map((x) => (
                <li key={x.id}>
                  <button onClick={() => onPick(x.id)} className="group grid w-full gap-1 px-4 py-3 text-left transition hover:bg-[#f8f9fc] sm:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)_auto] sm:items-center sm:gap-4">
                    <span>
                      <b className="text-sm text-[#1d2148]">{cnLabel(x.cn) || "No CN"}</b>
                      <span className="block text-xs text-[#6b7194]">{x.section || "No year level or set"}{wholeYear && x.sem ? `, ${x.sem}` : ""}</span>
                    </span>
                    <span className="text-xs text-[#3c4266]">{x.schedule || "No schedule set"}</span>
                    <span className="flex items-center gap-3 text-xs text-[#6b7194]">
                      {lastHeld.get(x.id) ? `${x.students} students` : "No attendance yet"}
                      <CaretRight size={14} className="text-[#8b90ad] transition group-hover:translate-x-0.5 group-hover:text-[#1d2148]" />
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

/** Which classes go into an instructor or department file. */
function ClassChecklist({ rows, excluded, showInstructor, matches, onToggle, onAll }: { rows: Array<{ x: ClassInfo; doc: SheetDoc }>; excluded: Set<string>; showInstructor: boolean; matches: (x: ClassInfo) => boolean; onToggle: (id: string) => void; onAll: (on: boolean) => void }) {
  const usable = rows.filter(({ doc }) => doc.report.dates.length > 0);
  const on = usable.filter(({ x }) => !excluded.has(x.id)).length;
  const shown = rows.filter(({ x }) => matches(x));
  return (
    <div className="mt-6">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-head text-[15px] font-bold text-[#1d2148]">Classes in this file <span className="font-sans text-xs font-medium text-[#6b7194]">{on} of {usable.length} with attendance</span></h3>
        {usable.length > 0 && <button onClick={() => onAll(on < usable.length)} className="btn btn-quiet btn-sm">{on < usable.length ? "Select all" : "Clear all"}</button>}
      </div>
      <ul className="max-h-[320px] divide-y divide-[#f0f1f6] overflow-y-auto rounded-xl border border-[#e3e5ef]">
        {shown.map(({ x, doc }) => {
          const has = doc.report.dates.length > 0;
          const checked = has && !excluded.has(x.id);
          return (
            <li key={x.id}>
              <button onClick={() => has && onToggle(x.id)} disabled={!has} className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left transition hover:bg-[#f8f9fc] disabled:cursor-not-allowed disabled:opacity-60" aria-pressed={checked}>
                {checked ? <CheckSquare size={18} weight="fill" className="shrink-0 text-[#1d2148]" /> : <Square size={18} className="shrink-0 text-[#a0a4bd]" />}
                <span className="min-w-0 flex-1">
                  <b className="text-sm text-[#1d2148]">{x.code}</b> <span className="text-sm text-[#3c4266]">{x.name}</span>
                  <span className="block truncate text-xs text-[#6b7194]">{[cnLabel(x.cn), x.section, showInstructor ? x.instructor || "No instructor" : ""].filter(Boolean).join(", ")}</span>
                </span>
                <span className={`shrink-0 text-xs ${has ? "text-[#3c4266]" : "text-[#9a6700]"}`}>{has ? `${doc.report.dates.length} class ${doc.report.dates.length === 1 ? "day" : "days"}` : "No attendance in this period"}</span>
              </button>
            </li>
          );
        })}
        {shown.length === 0 && <li className="p-5 text-center text-sm text-[#6b7194]">No class matches your search.</li>}
      </ul>
    </div>
  );
}

/** The class report's details: who teaches it, what, when and in which term. */
function ReportInfo({ x, photo }: { x: ClassInfo; photo: string | null }) {
  const facts: Array<[string, string]> = [
    ["CN", x.cn],
    ["Section", x.set ? `Set ${x.set}` : ""],
    ["Year level", x.yearLevel],
    ["Semester", [x.sem, schoolYearText(x.ay)].filter(Boolean).join(", ")],
    ["Schedule", x.schedule],
    ["Students", String(x.students)],
  ];
  const hue = hueFor(x.code);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex min-w-0 items-center gap-4">
        <SubjectMark code={x.code} size={56} />
        <div className="min-w-0">
          <p className="text-sm font-bold" style={{ color: hue.ink }}>{x.code}</p>
          <h2 className="font-head text-[26px] font-extrabold leading-[1.1] text-[#1d2148]">{x.name || "Untitled subject"}</h2>
          <p className="mt-1 flex items-center gap-2 text-sm text-[#3c4266]">
            {x.instructorId ? <Avatar person={personOf(x.instructor || "Instructor", photo)} size={22} /> : <UserCircle size={20} className="text-[#9a6700]" />}
            {x.instructor || "No instructor yet"}
          </p>
        </div>
      </div>
      <dl className="grid grid-cols-2 gap-x-6 gap-y-2.5 rounded-xl bg-[#f8f9fc] px-4 py-3 sm:grid-cols-3 xl:grid-cols-6">
        {facts.map(([label, value]) => (
          <div key={label} className={label === "Schedule" ? "col-span-2" : ""}>
            <dt className="text-xs text-[#8b90ad]">{label}</dt>
            <dd className="text-sm font-semibold text-[#1d2148]">{value || "Not set"}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
