/**
 * Plain summaries for the admin "Attendance monitoring" and "Attendance records"
 * pages. Pure functions over the academy snapshot, so they are easy to test.
 *
 * Rules (same as academic.ts):
 * - Attendance % = (Present + Late) / recorded × 100, one decimal.
 * - Only sessions dated today or earlier count. Cancelled sessions never count.
 * - A session is "submitted" when it has an attendance_reports row.
 */
import {
  attendancePercentage,
  tallyStatuses,
  type AcademySnapshot,
  type DirectoryEntry,
  type StatusTally,
} from "@/lib/academic";

type Snap = Pick<AcademySnapshot, "classes" | "subjects" | "rosters" | "sessions" | "records" | "reports"> & {
  cancelledSessions?: AcademySnapshot["cancelledSessions"];
};

export type SessionSummary = {
  sessionId: string;
  classId: string;
  date: string;
  subjectCode: string;
  subjectName: string;
  cn: string;
  section: string;
  instructorName: string;
  tally: StatusTally;
  rate: number;
  enrolled: number;
  submitted: boolean;
  submittedAt: string | null;
};

export type ClassHealth = "no_instructor" | "not_started" | "waiting_submit" | "up_to_date";

export type ClassMonitor = {
  classId: string;
  subjectCode: string;
  subjectName: string;
  cn: string;
  section: string;
  instructorId: string | null;
  instructorName: string | null;
  enrolled: number;
  held: number;
  submitted: number;
  waiting: number;
  cancelled: number;
  lastDate: string | null;
  rate: number | null;
  health: ClassHealth;
};

function sectionOf(c: { year_level?: string | null; set_name?: string | null }): string {
  return [c.year_level, c.set_name ? `Set ${c.set_name}` : ""].filter(Boolean).join(" ");
}

export function summarizeSessions(snapshot: Snap, directory: Map<string, DirectoryEntry>, today: string): SessionSummary[] {
  const subjects = new Map(snapshot.subjects.map((s) => [s.id, s]));
  const classes = new Map(snapshot.classes.map((c) => [c.id, c]));
  const reportedAt = new Map(snapshot.reports.map((r) => [r.session_id, r.reported_at ?? null]));
  const statusesBySession = new Map<string, string[]>();
  for (const r of snapshot.records) {
    const list = statusesBySession.get(r.session_id) ?? [];
    list.push(String(r.status ?? ""));
    statusesBySession.set(r.session_id, list);
  }
  const out: SessionSummary[] = [];
  for (const s of snapshot.sessions) {
    const date = s.attendance_date ?? "";
    if (!date || date > today) continue;
    const c = classes.get(s.class_id);
    if (!c) continue;
    const subject = subjects.get(c.subject_id);
    const tally = tallyStatuses(statusesBySession.get(s.id) ?? []);
    const instructorId = c.instructor_id ?? s.instructor_id ?? null;
    out.push({
      sessionId: s.id,
      classId: c.id,
      date,
      subjectCode: subject?.subject_code ?? "",
      subjectName: subject?.subject_name ?? "",
      cn: c.cn ?? "",
      section: sectionOf(c),
      instructorName: (instructorId && directory.get(instructorId)?.name) || "No instructor",
      tally,
      rate: attendancePercentage(tally),
      enrolled: snapshot.rosters.get(c.id)?.length ?? 0,
      submitted: reportedAt.has(s.id),
      submittedAt: reportedAt.get(s.id) ?? null,
    });
  }
  return out.sort((a, b) => (a.date === b.date ? a.subjectCode.localeCompare(b.subjectCode) : a.date < b.date ? 1 : -1));
}

export function monitorClasses(snapshot: Snap, directory: Map<string, DirectoryEntry>, today: string): ClassMonitor[] {
  const sessions = summarizeSessions(snapshot, directory, today);
  const byClass = new Map<string, SessionSummary[]>();
  for (const s of sessions) byClass.set(s.classId, [...(byClass.get(s.classId) ?? []), s]);
  const cancelledByClass = new Map<string, number>();
  for (const s of snapshot.cancelledSessions ?? []) {
    if ((s.attendance_date ?? "") > today) continue;
    cancelledByClass.set(s.class_id, (cancelledByClass.get(s.class_id) ?? 0) + 1);
  }
  const subjects = new Map(snapshot.subjects.map((s) => [s.id, s]));
  return snapshot.classes
    .map((c) => {
      const list = byClass.get(c.id) ?? [];
      const subject = subjects.get(c.subject_id);
      const instructorId = c.instructor_id ?? null;
      const submitted = list.filter((s) => s.submitted).length;
      const waiting = list.length - submitted;
      const all = list.reduce<StatusTally>(
        (acc, s) => ({
          present: acc.present + s.tally.present,
          late: acc.late + s.tally.late,
          absent: acc.absent + s.tally.absent,
          excused: acc.excused + s.tally.excused,
          total: acc.total + s.tally.total,
        }),
        { present: 0, late: 0, absent: 0, excused: 0, total: 0 },
      );
      const health: ClassHealth = !instructorId
        ? "no_instructor"
        : list.length === 0
          ? "not_started"
          : waiting > 0
            ? "waiting_submit"
            : "up_to_date";
      return {
        classId: c.id,
        subjectCode: subject?.subject_code ?? "",
        subjectName: subject?.subject_name ?? "",
        cn: c.cn ?? "",
        section: sectionOf(c),
        instructorId,
        instructorName: (instructorId && directory.get(instructorId)?.name) || null,
        enrolled: snapshot.rosters.get(c.id)?.length ?? 0,
        held: list.length,
        submitted,
        waiting,
        cancelled: cancelledByClass.get(c.id) ?? 0,
        lastDate: list[0]?.date ?? null,
        rate: all.total > 0 ? attendancePercentage(all) : null,
        health,
      };
    })
    .sort((a, b) => healthOrder(a.health) - healthOrder(b.health) || a.subjectCode.localeCompare(b.subjectCode));
}

function healthOrder(h: ClassHealth): number {
  return h === "waiting_submit" ? 0 : h === "not_started" ? 1 : h === "no_instructor" ? 2 : 3;
}

export const HEALTH_TEXT: Record<ClassHealth, string> = {
  waiting_submit: "Saved, not submitted",
  not_started: "No attendance yet",
  no_instructor: "No instructor",
  up_to_date: "All submitted",
};

/** CSV text (Excel-friendly) for a list of rows. */
export function toCsv(header: string[], rows: Array<Array<string | number>>): string {
  const cell = (v: string | number) => {
    const text = String(v ?? "");
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return [header, ...rows].map((r) => r.map(cell).join(",")).join("\r\n");
}

export function downloadCsv(filename: string, csv: string): void {
  const blob = new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export type MarkLike = { date: string; status: string };

/** Attendance % per group (Present + Late over all marks), biggest groups first. */
export function rateByGroup<T extends MarkLike>(rows: T[], keyOf: (row: T) => string): Array<{ name: string; rate: number; marks: number }> {
  const groups = new Map<string, string[]>();
  for (const r of rows) {
    const key = keyOf(r) || "Not set";
    groups.set(key, [...(groups.get(key) ?? []), r.status]);
  }
  return Array.from(groups.entries())
    .map(([name, statuses]) => {
      const tally = tallyStatuses(statuses);
      return { name, rate: attendancePercentage(tally), marks: tally.total };
    })
    .sort((a, b) => b.marks - a.marks || a.name.localeCompare(b.name));
}

/** One point per date: counts and the attendance % for that day. */
export function dailyTrend<T extends MarkLike>(rows: T[]): Array<{ date: string; present: number; late: number; absent: number; rate: number }> {
  const byDate = new Map<string, string[]>();
  for (const r of rows) {
    if (!r.date) continue;
    byDate.set(r.date, [...(byDate.get(r.date) ?? []), r.status]);
  }
  return Array.from(byDate.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([date, statuses]) => {
      const t = tallyStatuses(statuses);
      return { date, present: t.present, late: t.late, absent: t.absent, rate: attendancePercentage(t) };
    });
}
