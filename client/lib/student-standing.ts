/**
 * Per-student, per-subject absence standing for the admin pages
 * (Students, Student detail, Attendance Risk). Pure and tested.
 *
 * A student's overall standing is their WORST subject: if they reached the
 * absence limit in one subject they need action, even when every other
 * subject is fine.
 */
import { normalizeStatus, type AcademySnapshot, type DirectoryEntry } from "@/lib/academic";
import { absenceStanding, worstStanding, type AbsenceRules, type Standing, type StandingLevel } from "@/lib/attendance-report";

type Snap = Pick<AcademySnapshot, "classes" | "subjects" | "rosters" | "sessions" | "records">;

export type SubjectStanding = {
  classId: string;
  subjectCode: string;
  subjectName: string;
  section: string;
  instructorId: string | null;
  instructorName: string;
  /** Marks in date order. */
  marks: Array<{ date: string; status: "Present" | "Late" | "Absent" }>;
  present: number;
  late: number;
  absent: number;
  rate: number | null;
  standing: Standing;
};

export type StudentStanding = {
  studentId: string;
  level: StandingLevel;
  /** Short reason from the worst subject, e.g. "IT 101: 4 absences — reached the limit". */
  note: string;
  subjects: SubjectStanding[];
};

export function computeStandings(
  snapshot: Snap,
  today: string,
  rules: AbsenceRules,
  directory?: Map<string, DirectoryEntry>
): Map<string, StudentStanding> {
  const subjects = new Map(snapshot.subjects.map((s) => [s.id, s]));
  const sessionById = new Map(snapshot.sessions.filter((s) => s.attendance_date && s.attendance_date <= today).map((s) => [s.id, s]));
  // classId -> studentId -> marks
  const marks = new Map<string, Map<string, Array<{ date: string; status: "Present" | "Late" | "Absent" }>>>();
  for (const r of snapshot.records) {
    const session = sessionById.get(r.session_id);
    if (!session) continue;
    const st = normalizeStatus(r.status);
    if (st === "Excused") continue;
    const perClass = marks.get(session.class_id) ?? new Map();
    const list = perClass.get(r.student_id) ?? [];
    list.push({ date: session.attendance_date as string, status: st });
    perClass.set(r.student_id, list);
    marks.set(session.class_id, perClass);
  }

  const out = new Map<string, StudentStanding>();
  for (const c of snapshot.classes) {
    const roster = snapshot.rosters.get(c.id) ?? [];
    const subject = subjects.get(c.subject_id);
    const instructorId = c.instructor_id ?? null;
    const instructorName = instructorId ? directory?.get(instructorId)?.name ?? "" : "";
    for (const st of roster) {
      const list = [...(marks.get(c.id)?.get(st.id) ?? [])].sort((a, b) => a.date.localeCompare(b.date));
      const present = list.filter((m) => m.status === "Present").length;
      const late = list.filter((m) => m.status === "Late").length;
      const absent = list.filter((m) => m.status === "Absent").length;
      const total = present + late + absent;
      const entry: SubjectStanding = {
        classId: c.id,
        subjectCode: subject?.subject_code ?? "",
        subjectName: subject?.subject_name ?? "",
        section: [c.year_level, c.set_name ? `Set ${c.set_name}` : ""].filter(Boolean).join(" "),
        instructorId,
        instructorName,
        marks: list,
        present,
        late,
        absent,
        rate: total ? Math.round(((present + late) / total) * 1000) / 10 : null,
        standing: absenceStanding(list.map((m) => m.status), rules),
      };
      const cur = out.get(st.id) ?? { studentId: st.id, level: "none" as StandingLevel, note: "", subjects: [] };
      cur.subjects.push(entry);
      out.set(st.id, cur);
    }
  }
  for (const s of out.values()) {
    s.subjects.sort((a, b) => a.subjectCode.localeCompare(b.subjectCode));
    s.level = worstStanding(s.subjects.map((x) => x.standing.level));
    const worst = s.subjects
      .filter((x) => x.standing.level === s.level)
      .sort((a, b) => b.absent - a.absent || b.standing.longestRun - a.standing.longestRun)[0];
    s.note =
      s.level === "none"
        ? "No attendance recorded yet"
        : s.level === "ok"
          ? "Within the absence limit in every subject"
          : `${worst?.subjectCode || "A subject"}: ${worst?.standing.note ?? ""}`;
  }
  return out;
}

/** Old status words kept for the existing pills and filters. */
export function standingStatusWord(level: StandingLevel): "Good Attendance" | "Needs Attention" | "Critical" | "No Records" {
  if (level === "limit") return "Critical";
  if (level === "warning") return "Needs Attention";
  if (level === "ok") return "Good Attendance";
  return "No Records";
}
