import { useMemo } from "react";
import { X } from "@phosphor-icons/react";
import type { DbRecord, DbSession } from "@/lib/academic";
import { buildClassReport, formatDay, formatShort, readAbsenceRules, weekdayShort } from "@/lib/attendance-report";
import type { ReportSubject } from "@/pages/instructor/ClassReportPanel";

type Status = "Present" | "Late" | "Absent";

/**
 * Summary of one class: the chosen date (including marks not saved yet)
 * and the whole subject so far. Every number comes from saved records or
 * the marks on screen; nothing is estimated.
 */
export default function AttendanceSummary(props: {
  subject: ReportSubject;
  date: string;
  today: string;
  roster: Array<{ id: string; uuid?: string; studentId: string; name: string }>;
  statuses: Record<string, Status | undefined>;
  dirty: boolean;
  dayCancelled: boolean;
  sessions: DbSession[];
  cancelled: DbSession[];
  records: DbRecord[];
  onClose: () => void;
}) {
  const { roster, statuses } = props;
  const total = roster.length;
  const present = roster.filter((s) => statuses[s.id] === "Present").length;
  const late = roster.filter((s) => statuses[s.id] === "Late").length;
  const absent = roster.filter((s) => statuses[s.id] === "Absent").length;
  const unmarked = total - present - late - absent;
  // Same as the summary on the page: students not marked are saved as absent.
  const dayRate = total > 0 ? Math.round(((present + late) / total) * 1000) / 10 : null;

  const rules = useMemo(() => readAbsenceRules(), []);
  const report = useMemo(() => {
    const ids = new Set(props.sessions.map((s) => s.id));
    const map = new Map<string, string | null>();
    for (const r of props.records) if (ids.has(r.session_id)) map.set(`${r.session_id}|${r.student_id}`, r.status);
    return buildClassReport({
      sessions: props.sessions,
      cancelled: props.cancelled,
      roster: roster.filter((s) => s.uuid).map((s) => ({ id: s.uuid as string, number: s.studentId, name: s.name })),
      statusOf: (sid, stid) => map.get(`${sid}|${stid}`),
      period: { kind: "all" },
      today: props.today,
      rules,
    });
  }, [props.sessions, props.cancelled, props.records, roster, props.today, rules]);

  const recent = report.perDate.slice(-12);
  const savedToday = report.dates.includes(props.date);
  const bar = (n: number) => (total ? `${(n / total) * 100}%` : "0%");

  return (
    <div className="fixed inset-0 z-[80] grid place-items-center bg-[#111216]/55 p-4" role="dialog" aria-modal="true" aria-label="Attendance summary">
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-[#f0ece7] px-6 py-5">
          <div>
            <p className="text-xs font-semibold text-[#3f51c5]">
              {props.subject.year} · Set {props.subject.set} · {props.subject.cn}
            </p>
            <h2 className="mt-0.5 font-display text-lg font-bold text-[#1d2433]">
              {props.subject.code} — {props.subject.name}
            </h2>
          </div>
          <button onClick={props.onClose} className="grid h-9 w-9 place-items-center rounded-full text-[#77736d] hover:bg-[#f5f2ed]" aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="overflow-y-auto px-6 py-5">
          <section>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-sm font-bold text-[#1d2433]">
                {weekdayShort(props.date)}, {formatDay(props.date)}
              </h3>
              <span className={`text-xs font-semibold ${props.dayCancelled ? "text-[#9a6700]" : props.dirty ? "text-[#9a6700]" : savedToday ? "text-[#1f7a45]" : "text-[#8c877f]"}`}>
                {props.dayCancelled ? "No class — not counted" : props.dirty ? "Not saved yet" : savedToday ? "Saved" : "Nothing saved for this date"}
              </span>
            </div>
            {props.dayCancelled ? (
              <p className="mt-2 text-xs text-[#77736d]">This date is marked as no class. It is left out of every count.</p>
            ) : (
              <>
                <div className="mt-3 flex h-3 overflow-hidden rounded-full bg-[#f1eee9]" aria-hidden>
                  <span style={{ width: bar(present) }} className="bg-[#2f9e5b]" />
                  <span style={{ width: bar(late) }} className="bg-[#e0a526]" />
                  <span style={{ width: bar(absent) }} className="bg-[#d9534f]" />
                </div>
                <dl className="mt-3 grid grid-cols-3 gap-2 text-xs sm:grid-cols-6">
                  {[
                    ["Total students", total, "text-[#1d2433]"],
                    ["Present", present, "text-[#1f7a45]"],
                    ["Late", late, "text-[#9a6700]"],
                    ["Absent", absent, "text-[#b42318]"],
                    ["Not marked", unmarked, "text-[#77736d]"],
                    ["Attendance", dayRate === null ? "—" : `${dayRate}%`, "text-[#1d2433]"],
                  ].map(([label, value, color]) => (
                    <div key={label as string}>
                      <dt className="text-[10px] text-[#8c877f]">{label}</dt>
                      <dd className={`font-display text-xl font-bold tabular-nums ${color}`}>{value}</dd>
                    </div>
                  ))}
                </dl>
                <p className="mt-2 text-[11px] text-[#8c877f]">
                  {total} students in this class.{unmarked > 0 ? ` When you save, the ${unmarked} not marked will be saved as absent.` : ""}
                </p>
              </>
            )}
          </section>

          <section className="mt-6 border-t border-[#f0ece7] pt-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-sm font-bold text-[#1d2433]">Whole subject so far</h3>
              <span className="text-xs text-[#8c877f]">
                {report.dates.length} class{report.dates.length === 1 ? "" : "es"} held
                {report.cancelledDates.length ? ` · ${report.cancelledDates.length} no class` : ""}
              </span>
            </div>
            {report.dates.length === 0 ? (
              <p className="mt-2 text-xs text-[#77736d]">No class has been saved yet. Numbers appear after the first save.</p>
            ) : (
              <>
                <dl className="mt-3 grid grid-cols-4 gap-2 text-xs">
                  {[
                    ["Present", report.totals.present],
                    ["Late", report.totals.late],
                    ["Absent", report.totals.absent],
                    ["Attendance", report.totals.rate === null ? "—" : `${report.totals.rate}%`],
                  ].map(([label, value]) => (
                    <div key={label as string}>
                      <dt className="text-[10px] text-[#8c877f]">{label}</dt>
                      <dd className="font-display text-xl font-bold tabular-nums text-[#1d2433]">{value}</dd>
                    </div>
                  ))}
                </dl>
                <p className="mt-4 text-[11px] font-semibold text-[#57534e]">Attendance per class {recent.length < report.perDate.length ? `(last ${recent.length})` : ""}</p>
                <div className="mt-2 flex h-28 gap-1.5">
                  {recent.map((p) => (
                    <div key={p.date} className="flex flex-1 flex-col items-center gap-1" title={`${formatDay(p.date)}: ${p.present} present, ${p.late} late, ${p.absent} absent`}>
                      <span className="text-[9px] font-semibold tabular-nums text-[#57534e]">{p.rate === null ? "—" : Math.round(p.rate)}</span>
                      <div className="flex w-full flex-1 items-end rounded bg-[#f5f2ed]">
                        <div className={`w-full rounded ${p.rate !== null && p.rate < 75 ? "bg-[#e7a19e]" : "bg-[#8a96e0]"}`} style={{ height: `${p.rate ?? 0}%` }} />
                      </div>
                      <span className="text-[9px] text-[#8c877f]">{formatShort(p.date).replace(" ", " ")}</span>
                    </div>
                  ))}
                </div>
              </>
            )}
          </section>

        </div>
      </div>
    </div>
  );
}
