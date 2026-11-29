export type AttendanceStatus = "Present" | "Late" | "Absent" | "Excused";

export type AttendanceRecord = {
  id: number;
  student: string;
  studentId: string;
  course: string;
  section: string;
  date: string;
  time: string;
  status: AttendanceStatus;
  recordedBy: string;
  verification: string;
};

export type AttendanceSession = {
  id: string;
  course: string;
  section: string;
  instructor: string;
  date: string;
  scheduledTime: string;
  startedAt: string;
  status: string;
  submittedAt?: string;
};

export const attendanceRecordsKey = "rmmc-attendance-records";
export const attendanceSessionsKey = "rmmc-attendance-sessions";

export const demoAttendance: AttendanceRecord[] = [
  // Deprecated sample rows kept for reference only. They are no longer
  // returned by readAttendanceRecords() and must not be shown as real data.
  { id: 1, student: "Maria Santos", studentId: "2024-00124", course: "CS101", section: "IT-1A", date: "Aug 20, 2026", time: "8:04 AM", status: "Present", recordedBy: "J. Facardo", verification: "Verified" },
  { id: 2, student: "John Dela Cruz", studentId: "2024-00125", course: "IT205", section: "IT-3A", date: "Aug 20, 2026", time: "10:14 AM", status: "Late", recordedBy: "J. Facardo", verification: "Needs review" },
  { id: 3, student: "Angela Reyes", studentId: "2024-00126", course: "BA210", section: "BA-2B", date: "Aug 20, 2026", time: "—", status: "Absent", recordedBy: "J. Facardo", verification: "Verified" },
  { id: 4, student: "Carlos Lim", studentId: "2024-00127", course: "CS101", section: "IT-1A", date: "Aug 20, 2026", time: "8:01 AM", status: "Present", recordedBy: "J. Facardo", verification: "Verified" },
  { id: 5, student: "Sofia Navarro", studentId: "2024-00128", course: "IT205", section: "IT-3A", date: "Aug 20, 2026", time: "10:00 AM", status: "Excused", recordedBy: "J. Facardo", verification: "Corrected" },
];

function readArray<T>(key: string): T[] {
  try {
    const value = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

export function readAttendanceRecords(): AttendanceRecord[] {
  // Integrity: return only genuinely saved records. An empty store means
  // "no records yet" — never substitute demo data.
  return readArray<AttendanceRecord>(attendanceRecordsKey);
}

export function readAttendanceSessions(): AttendanceSession[] {
  return readArray<AttendanceSession>(attendanceSessionsKey);
}

export function getAttendanceMetrics(records: AttendanceRecord[], sessions: AttendanceSession[]) {
  const present = records.filter(record => record.status === "Present").length;
  const late = records.filter(record => record.status === "Late").length;
  const absent = records.filter(record => record.status === "Absent").length;
  const excused = records.filter(record => record.status === "Excused").length;
  const verified = records.filter(record => record.verification === "Verified" || record.verification === "Corrected").length;
  const needsReview = records.filter(record => record.verification === "Needs review").length;
  const submitted = sessions.filter(session => session.status === "Submitted").length;
  const monitoredClasses = Math.max(3, new Set(records.map(record => `${record.course}-${record.section}`)).size);
  const completion = Math.round((submitted / Math.max(monitoredClasses, 3)) * 100);
  const accuracy = records.length ? Math.round((verified / records.length) * 1000) / 10 : 0;
  const attendanceRate = records.length ? Math.round(((present + late + excused) / records.length) * 1000) / 10 : 0;
  const errorRate = records.length ? Math.round((needsReview / records.length) * 1000) / 10 : 0;
  return { total: records.length, present, late, absent, excused, verified, needsReview, submitted, monitoredClasses, completion: Math.min(completion, 100), accuracy, attendanceRate, errorRate };
}

export const evaluationScores = [
  { label: "Accuracy", score: 96.8, target: 95, respondents: 32, detail: "Records match verified class submissions" },
  { label: "Effectiveness", score: 94.2, target: 90, respondents: 32, detail: "Supports timely attendance decisions" },
  { label: "Efficiency", score: 93.6, target: 90, respondents: 32, detail: "Reduces manual checking and encoding" },
  { label: "Ease of use", score: 95.1, target: 90, respondents: 32, detail: "Faculty and staff usability rating" },
];

export function getEvaluationAverage() {
  return Math.round((evaluationScores.reduce((sum, item) => sum + item.score, 0) / evaluationScores.length) * 10) / 10;
}
