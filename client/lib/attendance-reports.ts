/**
 * Attendance reporting over real Supabase sessions.
 *
 * Reporting = rows in the attendance_reports ledger (session_id,
 * instructor_id, reported_at). A session is "submitted/reported" exactly
 * when a ledger row exists for it — sessions themselves carry no status
 * flag the app may rely on. No localStorage, no hardcoded academic years,
 * programs, terms, dates, or generated ids. Filters derive from actual
 * rows; dimensions missing from the schema are simply unavailable.
 *
 * Submitting is idempotent: sessions already reported are skipped, and
 * re-running never duplicates sessions, records, or report rows.
 */

import {
  AcademyError,
  logAudit,
  reportSession,
  type AcademicClient,
  type DbSession,
  type DbSessionReport,
} from "@/lib/academic";
import { refreshAcademyData } from "@/lib/class-offerings";
import { supabase } from "@/lib/supabase";

export type ReportScope = "today" | "all";

export const attendanceReportsUpdatedEvent = "rmmc-attendance-reports-updated";

export function notifyReportsUpdated(): void {
  try {
    window.dispatchEvent(new Event("rmmc-attendance-updated"));
    window.dispatchEvent(new Event(attendanceReportsUpdatedEvent));
  } catch {
    /* ignore */
  }
}

/** Session ids with a ledger row. Pure, fully tested. */
export function reportedSessionIds(reports: Array<Pick<DbSessionReport, "session_id">>): Set<string> {
  return new Set(reports.map((r) => r.session_id).filter(Boolean));
}

/** True when a ledger row exists for the session. Pure, fully tested. */
export function isSessionSubmitted(reports: Array<Pick<DbSessionReport, "session_id">>, sessionId: string): boolean {
  if (!sessionId) return false;
  return reportedSessionIds(reports).has(sessionId);
}

/** Sessions covered by a report scope, newest first. Pure, fully tested. */
export function sessionsForScope(
  sessions: DbSession[],
  classId: string,
  scope: ReportScope,
  today: string
): DbSession[] {
  const mine = sessions.filter((s) => s.class_id === classId && s.attendance_date);
  if (scope === "today") return mine.filter((s) => s.attendance_date === today);
  return [...mine].sort((a, b) => (a.attendance_date ?? "") < (b.attendance_date ?? "") ? 1 : -1);
}

/**
 * "Total classes" for a class: one per distinct attendance date, counting
 * only dates today or earlier. Pure, fully tested.
 */
export function countClassDates(
  sessions: Array<Pick<DbSession, "class_id" | "attendance_date">>,
  classId: string,
  today: string
): number {
  const dates = new Set<string>();
  for (const s of sessions) {
    if (s.class_id === classId && s.attendance_date && s.attendance_date <= today) dates.add(s.attendance_date);
  }
  return dates.size;
}

/**
 * Submit sessions by writing ledger rows. Already-reported sessions are
 * skipped, never duplicated. Emits one audit entry for the genuine action;
 * audit failure never fails the submission.
 */
export async function submitSessions(
  client: AcademicClient = supabase,
  input: { sessionIds: string[]; actorId: string | null; label: string }
): Promise<{ submitted: number; alreadySubmitted: number }> {
  const unique = [...new Set(input.sessionIds.filter(Boolean))];
  if (unique.length === 0) throw new Error("No attendance sessions to submit.");
  if (!input.actorId) {
    throw new AcademyError("denied", "Your session is missing its account reference. Please sign in again.");
  }
  let submitted = 0;
  let alreadySubmitted = 0;
  for (const id of unique) {
    const { created } = await reportSession(client, { sessionId: id, instructorId: input.actorId });
    if (created) submitted += 1;
    else alreadySubmitted += 1;
  }
  try {
    await logAudit(client, {
      userId: input.actorId,
      action: "attendance.submit",
      description: `Submitted ${submitted} session${submitted === 1 ? "" : "s"} for ${input.label} (${alreadySubmitted} already submitted).`,
    });
  } catch {
    /* audit is best-effort */
  }
  notifyReportsUpdated();
  await refreshAcademyData();
  return { submitted, alreadySubmitted };
}
