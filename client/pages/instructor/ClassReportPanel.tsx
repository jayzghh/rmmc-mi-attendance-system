import { useMemo, useState } from "react";
import { toast } from "sonner";
import { DownloadSimple, PaperPlaneTilt, Printer, CheckCircle } from "@phosphor-icons/react";
import PeriodPicker, { usePeriod } from "@/components/reports/PeriodPicker";
import type { DbRecord, DbSession } from "@/lib/academic";
import { withTimeout } from "@/lib/academic";
import {
  buildClassReport,
  buildTermReports,
  formatDay,
  formatShort,
  gradingWindows,
  periodSlug,
  readAbsenceRules,
  TERM_LABEL,
  TERMS,
  weekdayShort,
} from "@/lib/attendance-report";
import { printHtml, sheetsHtml } from "@/lib/report-print";
import { reportName } from "@/lib/report-name";
import { safeFileName, scheduleText, schoolYearText, semesterText, type SheetMeta } from "@/lib/report-export";
import { downloadExcel } from "@/lib/report-excel";
import { submitSessions } from "@/lib/attendance-reports";
import { notifyRemoteAdmins, type RpcClient } from "@/lib/notify-remote";
import { supabase } from "@/lib/supabase";

const MARK_STYLE: Record<string, string> = {
  P: "text-[#1f7a45]",
  L: "text-[#9a6700]",
  A: "bg-[#fdecea] text-[#b42318]",
  "": "text-[#b7b1a8]",
};

export type ReportSubject = {
  classId: string;
  code: string;
  name: string;
  cn: string;
  year: string;
  set: string;
  room: string;
  schedule: string;
  academicYear?: string;
  semester?: string;
  day?: string;
  startTime?: string;
  endTime?: string;
};

export default function ClassReportPanel(props: {
  subject: ReportSubject;
  sessions: DbSession[];
  cancelled: DbSession[];
  roster: Array<{ uuid?: string; studentId: string; name: string }>;
  records: DbRecord[];
  reportedIds: Set<string>;
  selectedDate: string;
  today: string;
  userId: string | null;
  instructorName: string;
  departmentName?: string;
}) {
  const { subject, sessions, today } = props;
  const ps = usePeriod(props.selectedDate || today, "term");
  const period = ps.period;
  const [sending, setSending] = useState(false);

  const heldDates = useMemo(
    () => [...new Set(sessions.map((s) => s.attendance_date ?? "").filter((d) => d && d <= today))].sort().reverse(),
    [sessions, today]
  );

  const statusIndex = useMemo(() => {
    const ids = new Set(sessions.map((s) => s.id));
    const map = new Map<string, string | null>();
    for (const r of props.records) if (ids.has(r.session_id)) map.set(`${r.session_id}|${r.student_id}`, r.status);
    return map;
  }, [sessions, props.records]);

  const rules = useMemo(() => readAbsenceRules(), []);
  const input = useMemo(
    () => ({
      sessions,
      cancelled: props.cancelled,
      // Reports list students "Last name, First name", sorted by last name.
      roster: props.roster.filter((s) => s.uuid).map((s) => ({ id: s.uuid as string, number: s.studentId, name: reportName(s.name) })),
      statusOf: (sid: string, stid: string) => statusIndex.get(`${sid}|${stid}`),
      today,
      rules,
    }),
    [sessions, props.cancelled, props.roster, statusIndex, today, rules]
  );
  const report = useMemo(() => buildClassReport({ ...input, period }), [input, period]);
  const windows = useMemo(() => {
    const first = [...sessions, ...props.cancelled].map((s) => s.attendance_date ?? "").filter((d) => d && d <= today).sort()[0];
    return first ? gradingWindows(first) : null;
  }, [sessions, props.cancelled, today]);
  const [adviser, setAdviser] = useState("");
  const [paperColumns, setPaperColumns] = useState(false);

  const periodSessions = useMemo(() => {
    const set = new Set(report.dates);
    return sessions.filter((s) => s.attendance_date && set.has(s.attendance_date));
  }, [sessions, report.dates]);
  const alreadySent = periodSessions.filter((s) => props.reportedIds.has(s.id)).length;
  const reachedLimit = report.rows.filter((r) => r.standing.level === "limit").length;
  const nearLimit = report.rows.filter((r) => r.standing.level === "warning").length;

  const section = [subject.year, subject.set ? `Set ${subject.set}` : "", subject.cn ? `CN ${subject.cn}` : ""].filter(Boolean).join(" · ");
  const meta: SheetMeta = {
    schoolYear: subject.academicYear ?? "",
    semester: subject.semester ?? "",
    subjectCode: subject.code,
    subjectName: subject.name,
    cn: subject.cn,
    yearLevel: subject.year,
    set: subject.set,
    schedule: subject.day !== undefined ? scheduleText({ day: subject.day, startTime: subject.startTime, endTime: subject.endTime, room: subject.room }) : [subject.schedule, subject.room].filter(Boolean).join(", "),
    instructor: props.instructorName || "",
    adviser: adviser.trim() || undefined,
    department: props.departmentName,
  };

  const download = async () => {
    if (report.dates.length === 0) return toast.error("No classes were recorded in this period.");
    try {
      const terms = period.kind === "all" ? buildTermReports(input) : undefined;
      await downloadExcel(safeFileName(subject.code, subject.set ? `Set ${subject.set}` : "", subject.cn ? `CN ${subject.cn}` : "", periodSlug(period), schoolYearText(subject.academicYear), semesterText(subject.semester)), [{ meta, report, terms }], { paperColumns });
      toast.success("Excel file downloaded.");
    } catch (err) {
      toast.error(err instanceof Error ? `Couldn't make the Excel file: ${err.message}` : "Couldn't make the Excel file.");
    }
  };
  const print = () => {
    if (report.dates.length === 0) return toast.error("No classes were recorded in this period.");
    const terms = period.kind === "all" ? buildTermReports(input) : undefined;
    if (!printHtml(sheetsHtml([{ report, meta, terms }], { paperColumns }))) toast.error("Your browser blocked the new tab. Allow pop-ups for this site, then try again.");
  };
  const send = async () => {
    if (!props.userId || sending) return;
    if (periodSessions.length === 0) return toast.error("No classes were recorded in this period.");
    setSending(true);
    try {
      const result = await withTimeout(
        submitSessions(supabase, { sessionIds: periodSessions.map((s) => s.id), actorId: props.userId, label: `${subject.code} — ${subject.name} (${report.label})` }),
        60_000,
        "Sending the report"
      );
      const rate = report.totals.rate === null ? "no marks" : `${report.totals.rate}% attendance`;
      const flags = [reachedLimit ? `${reachedLimit} reached the absence limit` : "", nearLimit ? `${nearLimit} one absence away` : ""].filter(Boolean).join(", ");
      await notifyRemoteAdmins(supabase as unknown as RpcClient, {
        title: `Attendance report · ${subject.code} ${subject.set ? `Set ${subject.set}` : ""}`.trim(),
        message: `${props.instructorName || "An instructor"} sent ${report.label} for ${subject.code} — ${subject.name} (${section}): ${report.dates.length} class${report.dates.length === 1 ? "" : "es"}, ${rate}.${flags ? ` Students: ${flags}.` : ""} Open Reports to view or print it.`,
        type: "attendance",
      });
      toast.success(
        result.submitted > 0
          ? `Report sent to the department head (${result.submitted} new class${result.submitted === 1 ? "" : "es"}).`
          : "Report sent again to the department head."
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't send the report.");
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="border-b border-[#f0ece7] bg-white">
      <div className="px-5 pb-4 pt-5">
        <h3 className="font-display text-base font-bold text-[#1d2433]">Attendance report</h3>
        <p className="mt-1 max-w-2xl text-xs leading-5 text-[#77736d]">
          Choose a grading period or the dates your department head asked for. Print it and sign it, save it as PDF, download it for Excel, or send it straight to the department head.
        </p>

        <div className="mt-4">
          <PeriodPicker state={ps} today={today} heldDates={heldDates} termWindows={windows} />
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-[#57534e]">
          <label className="flex items-center gap-2">
            Adviser <span className="text-[#8c877f]">(optional)</span>
            <input value={adviser} onChange={(e) => setAdviser(e.target.value)} placeholder="Name, if the class has one" className="h-9 w-56 rounded-lg border border-[#e5e2dc] px-2.5 text-xs outline-none focus:border-[#3f51c5]" />
          </label>
          <label className="flex cursor-pointer items-center gap-2">
            <input type="checkbox" checked={paperColumns} onChange={(e) => setPaperColumns(e.target.checked)} className="h-4 w-4 accent-[#3f51c5]" />
            PDF: add blank SIGN, ASS., ACT., QUIZ and REC. columns like the paper sheet
          </label>
        </div>
      </div>

      <div className="grid grid-cols-2 border-y border-[#f0ece7] bg-[#fbfaf8] text-xs sm:grid-cols-5">
        {[
          ["Classes held", String(report.dates.length)],
          ["Present", String(report.totals.present)],
          ["Late", String(report.totals.late)],
          ["Absent", String(report.totals.absent)],
          ["Attendance", report.totals.rate === null ? "—" : `${report.totals.rate}%`],
        ].map(([label, value]) => (
          <div key={label} className="border-r border-[#f0ece7] px-5 py-3 last:border-r-0">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[#8c877f]">{label}</p>
            <p className="mt-0.5 font-display text-lg font-bold tabular-nums text-[#1d2433]">{value}</p>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-xs">
        <p className="text-[#57534e]">
          <b>{report.label}</b>
          {report.cancelledDates.length > 0 && <span className="text-[#8c877f]"> · No class on {report.cancelledDates.map(formatShort).join(", ")} (not counted)</span>}
          {periodSessions.length > 0 && (
            <span className={alreadySent === periodSessions.length ? "text-[#1f7a45]" : "text-[#8c877f]"}>
              {" "}· {alreadySent === periodSessions.length ? <><CheckCircle size={12} weight="fill" className="inline" /> Already sent to the department head</> : `${alreadySent} of ${periodSessions.length} classes sent before`}
            </span>
          )}
        </p>
        <div className="flex flex-wrap gap-2">
          <button onClick={print} className="inline-flex items-center gap-1.5 rounded-lg border border-[#e5ded5] px-3 py-2 font-bold text-[#1d2433] hover:bg-[#faf8f4]"><Printer size={14} /> Print / PDF</button>
          <button onClick={() => void download()} className="inline-flex items-center gap-1.5 rounded-lg border border-[#e5ded5] px-3 py-2 font-bold text-[#1d2433] hover:bg-[#faf8f4]"><DownloadSimple size={14} /> Excel</button>
          <button onClick={send} disabled={sending || periodSessions.length === 0} className="inline-flex items-center gap-1.5 rounded-lg bg-[#3f51c5] px-3 py-2 font-bold text-white disabled:opacity-50"><PaperPlaneTilt size={14} /> {sending ? "Sending…" : "Send to department head"}</button>
        </div>
      </div>

      {(reachedLimit > 0 || nearLimit > 0) && (
        <p className="mx-5 mb-3 rounded-lg bg-[#fff7ed] px-3 py-2 text-xs text-[#9a3412]">
          {reachedLimit > 0 && <><b>{reachedLimit}</b> student{reachedLimit === 1 ? " has" : "s have"} reached the absence limit ({rules.maxAbsences} absences or {rules.maxConsecutive} in a row). </>}
          {nearLimit > 0 && <><b>{nearLimit}</b> {nearLimit === 1 ? "is" : "are"} one absence away.</>}
        </p>
      )}

      {report.dates.length === 0 ? (
        <p className="px-5 pb-6 text-xs text-[#8c877f]">No attendance was recorded in this period. Pick another period above.</p>
      ) : (
        <div className="max-h-[480px] overflow-auto">
          <table className="w-full border-separate border-spacing-0 text-left text-xs">
            <thead className="sticky top-0 z-10 bg-white text-[10px] uppercase tracking-wider text-[#8c877f]">
              <tr>
                <th className="sticky left-0 z-10 border-b border-[#f0ece7] bg-white px-5 py-2">Student name</th>
                {report.dates.map((d) => (
                  <th key={d} className="border-b border-[#f0ece7] px-1.5 py-2 text-center font-semibold normal-case tracking-normal">
                    <span className="block text-[9px] uppercase text-[#a8a29a]">{weekdayShort(d)}</span>
                    {formatShort(d)}
                  </th>
                ))}
                <th className="border-b border-[#f0ece7] px-2 text-center">P</th>
                <th className="border-b border-[#f0ece7] px-2 text-center">L</th>
                <th className="border-b border-[#f0ece7] px-2 text-center">A</th>
                <th className="border-b border-[#f0ece7] px-2 text-right">%</th>
                <th className="border-b border-[#f0ece7] px-5">Absence standing</th>
              </tr>
            </thead>
            <tbody>
              {report.rows.map((r, n) => (
                <tr key={r.id} className="hover:bg-[#fbfaf8]">
                  <td className="sticky left-0 whitespace-nowrap border-b border-[#f5f1ec] bg-white px-5 py-2">
                    <span className="mr-2 inline-block w-5 text-right text-[11px] tabular-nums text-[#8c877f]">{n + 1}</span>
                    <b className="text-[#1d2433]">{r.name}</b>
                  </td>
                  {r.marks.map((m, i) => (
                    <td key={i} className="border-b border-[#f5f1ec] px-1 text-center">
                      <span className={`inline-grid h-6 w-6 place-items-center rounded font-bold ${MARK_STYLE[m]}`}>{m || "—"}</span>
                    </td>
                  ))}
                  <td className="border-b border-[#f5f1ec] text-center tabular-nums">{r.present}</td>
                  <td className="border-b border-[#f5f1ec] text-center tabular-nums">{r.late}</td>
                  <td className="border-b border-[#f5f1ec] text-center tabular-nums">{r.absent}</td>
                  <td className="border-b border-[#f5f1ec] px-2 text-right font-semibold tabular-nums">{r.rate === null ? "—" : `${r.rate}%`}</td>
                  <td className={`border-b border-[#f5f1ec] px-5 ${r.standing.level === "limit" ? "font-semibold text-[#b42318]" : r.standing.level === "warning" ? "font-semibold text-[#9a6700]" : "text-[#77736d]"}`}>
                    {r.standing.note}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="px-5 py-3 text-[10px] text-[#a8a29a]">
        P = Present · L = Late (counts as attended) · A = Absent · — = not marked. Standing counts the whole subject so far. Today is {formatDay(today)}.
      </p>
    </div>
  );
}
