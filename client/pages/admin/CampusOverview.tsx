import { useMemo } from "react";
import { EmptyState, hueFor, monogram } from "@/components/academy/ui";
import { monitorClasses, summarizeSessions } from "@/lib/attendance-overview";
import { attendancePercentage, enrolledStudents, tallyStatuses, type AcademySnapshot, type DirectoryEntry } from "@/lib/academic";
import type { Department } from "@/lib/departments";
import type { Person } from "@/lib/people";
import { rateTone } from "./AttendancePages";

type Props = {
  snapshot: AcademySnapshot;
  directory: Map<string, DirectoryEntry>;
  departments: Department[];
  people: Person[];
  today: string;
  threshold: number;
  pendingRequests: number;
  homeId: string | null;
  onOpenDepartment: (id: string) => void;
  onOpenRequests: () => void;
};

type Row = {
  id: string;
  name: string;
  heads: Person[];
  instructors: number;
  classes: number;
  students: number;
  noInstructor: number;
  waiting: number;
  notStarted: number;
  sessions: number;
  rate: number | null;
};

/** Top admin's own dashboard: every department side by side. View only. */
export default function CampusOverview({ snapshot, directory, departments, people, today, threshold, pendingRequests, homeId, onOpenDepartment, onOpenRequests }: Props) {
  const rows = useMemo<Row[]>(() => {
    const monitors = monitorClasses(snapshot, directory, today);
    const sessions = summarizeSessions(snapshot, directory, today);
    const deptOfClass = new Map(snapshot.classes.map((c) => [c.id, c.department_id ?? null]));
    return departments.map((d) => {
      const classIds = new Set(snapshot.classes.filter((c) => c.department_id === d.id).map((c) => c.id));
      const m = monitors.filter((r) => classIds.has(r.classId));
      const s = sessions.filter((x) => deptOfClass.get(x.classId) === d.id);
      const statuses: string[] = [];
      const sessionIds = new Set(s.map((x) => x.sessionId));
      for (const r of snapshot.records) if (sessionIds.has(r.session_id)) statuses.push(String(r.status ?? ""));
      const tally = tallyStatuses(statuses);
      return {
        id: d.id,
        name: d.name,
        heads: people.filter((p) => p.role === "admin" && p.department_id === d.id),
        instructors: people.filter((p) => p.role === "instructor" && p.department_id === d.id).length,
        classes: classIds.size,
        students: enrolledStudents(snapshot.students, snapshot.rosters, snapshot.classes.map((c) => c.id)).filter((st) => st.department_id === d.id).length,
        noInstructor: m.filter((r) => r.health === "no_instructor").length,
        waiting: m.reduce((sum, r) => sum + r.waiting, 0),
        notStarted: m.filter((r) => r.health === "not_started").length,
        sessions: s.length,
        rate: tally.total ? attendancePercentage(tally) : null,
      };
    });
  }, [snapshot, directory, departments, people, today]);

  const totals = rows.reduce(
    (acc, r) => ({ classes: acc.classes + r.classes, students: acc.students + r.students, issues: acc.issues + r.noInstructor + r.waiting + r.notStarted }),
    { classes: 0, students: 0, issues: 0 },
  );
  const allStatuses = snapshot.records.map((r) => String(r.status ?? ""));
  const campusRate = allStatuses.length ? attendancePercentage(tallyStatuses(allStatuses)) : null;

  return (
    <main className="px-4 py-6 sm:px-8 sm:py-8">
      <div className="mx-auto max-w-6xl">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <h1 className="font-display text-[26px] font-extrabold leading-tight tracking-tight text-[#1b1f3b] sm:text-[30px]">Campus overview</h1>
            <p className="mt-1 max-w-2xl text-sm text-[#77736d]">
              Every department side by side, up to today. You can look inside any department; only its department head changes its data.
            </p>
          </div>
          {pendingRequests > 0 && (
            <button onClick={onOpenRequests} className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#f8f1e3] px-4 text-xs font-bold text-[#7a5410]">
              <span className="grid h-5 min-w-5 place-items-center rounded-full bg-[#a8741a] px-1 text-[10px] text-white">{pendingRequests}</span>
              {pendingRequests === 1 ? "Head request waiting" : "Head requests waiting"}
            </button>
          )}
        </div>

        <dl className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-4">
          {[
            ["Departments", String(departments.length), "#1b1f3b"],
            ["Classes", String(totals.classes), "#1b1f3b"],
            ["Students", String(totals.students), "#1b1f3b"],
            ["Campus attendance", campusRate === null ? "–" : `${campusRate}%`, rateTone(campusRate, threshold)],
          ].map(([label, value, tone]) => (
            <div key={label} className="flex flex-col-reverse rounded-2xl bg-white p-4 ring-1 ring-[#e8e4dd]">
              <dt className="text-xs text-[#77736d]">{label}</dt>
              <dd className="font-display text-2xl font-extrabold tabular-nums" style={{ color: tone }}>{value}</dd>
            </div>
          ))}
        </dl>

        <div className="mt-6">
          {rows.length === 0 ? (
            <EmptyState title="No departments yet" body="Create a department, or approve a department head's request." />
          ) : (
            <div className="overflow-x-auto rounded-2xl bg-white ring-1 ring-[#e8e4dd]">
              <table className="w-full min-w-[860px] text-left text-xs">
                <thead>
                  <tr className="border-b border-[#f0ece6] text-[11px] text-[#8c877f]">
                    <th className="px-5 py-3 font-semibold normal-case tracking-normal">Department</th>
                    <th className="py-3 text-right font-semibold normal-case tracking-normal">Classes</th>
                    <th className="py-3 text-right font-semibold normal-case tracking-normal">Students</th>
                    <th className="py-3 text-right font-semibold normal-case tracking-normal">Instructors</th>
                    <th className="py-3 pl-6 font-semibold normal-case tracking-normal">Needs attention</th>
                    <th className="py-3 text-right font-semibold normal-case tracking-normal">Attendance</th>
                    <th className="py-3 pr-5" />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const hue = hueFor(r.name);
                    const issues = [
                      r.noInstructor ? `${r.noInstructor} without instructor` : "",
                      r.notStarted ? `${r.notStarted} with no attendance` : "",
                    ].filter(Boolean);
                    return (
                      <tr key={r.id} className="border-b border-[#f3f0ea] last:border-0">
                        <td className="px-5 py-3.5">
                          <div className="flex items-center gap-3">
                            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl font-display text-xs font-extrabold" style={{ background: hue.wash, color: hue.ink }}>{monogram(r.name)}</span>
                            <div className="min-w-0">
                              <strong className="block truncate text-sm text-[#1b1f3b]">{r.name}{r.id === homeId && <span className="ml-2 text-[11px] font-semibold text-[#3f51c5]">yours</span>}</strong>
                              <span className="block truncate text-[11px] text-[#8c877f]">{r.heads.length ? `Head: ${r.heads.map((h) => h.full_name || h.email).join(", ")}` : r.id === homeId ? "Run by you" : "No department head yet"}</span>
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 text-right tabular-nums">{r.classes}</td>
                        <td className="py-3.5 text-right tabular-nums">{r.students}</td>
                        <td className="py-3.5 text-right tabular-nums">{r.instructors}</td>
                        <td className="py-3.5 pl-6">
                          {r.classes === 0 ? <span className="text-[#a19c94]">No classes yet</span> : issues.length ? <span className="text-[#8a5d12]">{issues.join(", ")}</span> : <span className="text-[#2f7d4f]">All good</span>}
                        </td>
                        <td className="py-3.5 text-right font-display text-sm font-bold tabular-nums" style={{ color: rateTone(r.rate, threshold) }}>{r.rate === null ? "–" : `${r.rate}%`}</td>
                        <td className="py-3.5 pr-5 text-right">
                          <button onClick={() => onOpenDepartment(r.id)} className="h-8 rounded-[10px] px-3 text-[11px] font-bold" style={{ background: hue.wash, color: hue.ink }}>
                            {r.id === homeId ? "Open" : "View"}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
