import { Component, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Books as PhBooks,
  CalendarDots as PhCalendar,
  CheckCircle as PhCheck,
  DownloadSimple as PhDownload,
  FileXls as PhFileXls,
  Plus as PhPlus,
  SpinnerGap as PhSpinner,
  Table as PhTable,
  Trash as PhTrash,
  UploadSimple as PhUpload,
  UsersThree as PhUsers,
  WarningCircle as PhWarn,
  X as PhX,
} from "@phosphor-icons/react";
import "@/styles/curriculum.css";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Bell,
  BookOpen,
  CalendarCheck,
  ChevronDown,
  ClipboardCheck,
  Copy,
  Download,
  FileCheck2,
  FileText,
  Gauge,
  GraduationCap,
  KeyRound,
  LockKeyhole,
  LayoutDashboard,
  Mail,
  Menu,
  Moon,
  PanelLeftClose,
  Palette,
  Pencil,
  Plus,
  Printer,
  Search,
  Settings,
  ShieldCheck,
  Smartphone,
  Sun,
  TrendingUp,
  Upload,
  UserRound,
  Users,
  X,
  Trash2,
  Loader2,
  Building2,
  BellRing,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Student,
  Target,
} from "@/components/icons";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  attendanceThresholdKey,
  defaultAttendanceThreshold,
  getRiskLevel,
  type AcademicYear,
  type AttendanceRecord,
  type FacultySubmission,
  type PresentStatus,
  type ResearchResponse,
  type Semester,
  type SetName,
  type StudentRecord,
  type Term,
  type YearLevel,
} from "@/lib/admin-data";
import {
  formatRelativeTime,
  getAdminUser,
  getMessageIdFromSearch,
  getNotifications,
  getUnreadMessageCount,
  getUnreadNotificationCount,
  markAllNotificationsRead,
  markNotificationRead,
  messagesUpdatedEvent,
  notificationsUpdatedEvent,
  notifyUser,
  resolveUserName,
  setRealDirectoryCache,
  syncLocalIdentityFromAuth,
} from "@/lib/communications";
import { useAuth } from "@/lib/auth";
import {
  adminDepartmentId,
  canEditDepartment,
  fetchDepartments,
  homeDepartmentId,
  isTopAdminUser,
  setActiveDepartmentId,
  setHomeDepartment,
  setLockedDepartment,
  useCanEditActiveDepartment,
  useDepartmentList,
} from "@/lib/departments";
import CampusOverview from "@/pages/admin/CampusOverview";
import { fetchPendingRequests } from "@/lib/adminRequests";
import "@/styles/pro-skin.css";
import "@/styles/dark-skin.css";
import HeroScene from "@/components/HeroScene";
import CampusBuddy from "@/components/buddy/CampusBuddy";
import { LiveClockChip } from "@/components/buddy/LiveClock";
import { greetingFor, useDayPart } from "@/lib/daypart";
import Sticker, { type StickerName } from "@/components/Sticker";
import { CHART, SERIES, STATUS, STATUS_TINT, rateColor as paletteRateColor } from "@/lib/palette";
import { CountUp, GrowBar, LineReveal, Reveal } from "@/components/motion";
import { motion } from "framer-motion";
import { useActiveDepartmentId, useDepartmentName } from "@/lib/departments";
import MyProfile from "@/components/profile/MyProfile";
import PeoplePage from "@/components/profile/PeoplePage";
import { DepartmentSwitcher } from "@/components/DepartmentSwitcher";
import BrandLoader from "@/components/BrandLoader";
import CommsCenter from "@/components/CommsCenter";
import GlyphHeader from "@/components/GlyphHeader";
import ClassCalendar from "@/pages/admin/ClassCalendar";
import { GlyphCalendar, GlyphFlag, GlyphPulse, GlyphRoll, GlyphSheet } from "@/components/glyphs";
import SettingsCenter from "@/components/settings/SettingsCenter";
import { revealThemeChange, usePref, useWorkspaceTheme } from "@/lib/preferences";
import StudentsDirectory from "@/pages/admin/StudentsDirectory";
import AbsenceWatch from "@/pages/admin/AbsenceWatch";
import ReportCenter from "@/pages/admin/ReportCenter";
import { scheduleLine } from "@/lib/time-format";
import DepartmentsPage from "@/pages/admin/DepartmentsPage";
import ClassesWorkspace, { type RosterStudent } from "@/pages/admin/ClassesWorkspace";
import { MonitoringView } from "@/pages/admin/AttendancePages";
import { dailyTrend, downloadCsv, rateByGroup, toCsv } from "@/lib/attendance-overview";
import EvaluationForm from "@/components/evaluation/EvaluationForm";
import AuditLog from "@/pages/admin/AuditLog";
import {
  fetchAnswers as fetchEvaluationAnswers,
  fetchQuestions as fetchEvaluationQuestions,
  interpret as interpretEvaluation,
  summarizeEvaluation,
} from "@/lib/evaluation";
import { usePeople } from "@/lib/usePeople";
import { useQuery } from "@tanstack/react-query";
import { alertSignature, describeAlerts, runEarlyWarning } from "@/lib/earlyWarning";
import { useRemoteBellLayer } from "@/lib/useBellNotifications";
import { useRemoteInboxLayer } from "@/lib/useInboxRemote";
import { mergeNotificationLists } from "@/lib/notifications-remote";
import FloatingInbox from "@/components/FloatingInbox";
import {
  AcademyError,
  attendancePercentage,
  enrichClass,
  logAudit,
  summarizeStudents,
  tallyStatuses,
  toAdminRows,
  toStudentRecords,
  todayKey,
  trendByDate,
  useAdminAcademy,
  useAuditEntries,
  type AcademySnapshot,
  type DirectoryEntry,
  type DbSubject,
} from "@/lib/academic";
import { syncClassOfferingsCache, registerAcademyRefresher } from "@/lib/class-offerings";
import { supabase as supabaseClient } from "@/lib/supabase";
import { enrolledStudents, withTimeout } from "@/lib/academic";
import { academicYearOptions, currentAcademicYear } from "@/lib/academic-years";
import {
  addStudentsToClass,
  assignInstructorToClass,
  mapRowKeys,
  buildImportPreview,
  confirmImportPreview,
  createClass,
  deleteClass,
  downloadCSVTemplate,
  generateAssignmentCode,
  getClassAttendanceUsage,
  importClassesFromFile,
  unassignInstructor,
  type ClassOffering,
  type ImportPreview,
  type ImportStage,
} from "@/lib/class-offerings";

const navAll: Array<{ label: string; icon: typeof LayoutDashboard; path: string; topAdminOnly?: boolean }> = [
  { label: "Dashboard", icon: LayoutDashboard, path: "/dashboard" },
  { label: "Departments", icon: Building2, path: "/departments", topAdminOnly: true },
  { label: "Attendance Monitoring", icon: GlyphPulse as unknown as typeof LayoutDashboard, path: "/monitoring" },
  { label: "Class Calendar", icon: GlyphCalendar as unknown as typeof LayoutDashboard, path: "/calendar" },
  { label: "Students", icon: GlyphRoll as unknown as typeof LayoutDashboard, path: "/students" },
  { label: "Classes / Subjects", icon: BookOpen, path: "/courses" },
  { label: "Analytics", icon: BarChart3, path: "/analytics" },
  { label: "Attendance Risk", icon: GlyphFlag as unknown as typeof LayoutDashboard, path: "/risk" },
  { label: "Reports", icon: GlyphSheet as unknown as typeof LayoutDashboard, path: "/reports" },
  { label: "Research Evaluation", icon: Gauge, path: "/research" },
  { label: "Audit Logs", icon: ClipboardCheck, path: "/audit" },
  { label: "Settings", icon: Settings, path: "/settings" },
  { label: "People", icon: Users, path: "/people" },
];

const PILL_PRESENT = "bg-[#eef0ff] text-[#3241b8]";
const PILL_LATE = "bg-[#f4f0ff] text-[#6a46d6]";
const PILL_ABSENT = "bg-[#fff1ef] text-[#d4402f]";
const PILL_SKY = "bg-[#ecf8fd] text-[#23799f]";
const PILL_FOG = "bg-[#f1f2f8] text-[#586079]";
const statusColors: Record<string, string> = {
  Present: PILL_PRESENT,
  Late: PILL_LATE,
  Absent: PILL_ABSENT,
  Excused: PILL_SKY,
  Submitted: PILL_PRESENT,
  Pending: PILL_LATE,
  "Not Started": PILL_FOG,
  Flagged: PILL_ABSENT,
  "Good Attendance": PILL_PRESENT,
  "Needs Attention": PILL_LATE,
  Critical: PILL_ABSENT,
  GOOD: PILL_PRESENT,
  "NEEDS ATTENTION": "bg-amber-50 text-amber-700",
  CRITICAL: "bg-rose-50 text-rose-700",
};

const chartColors = SERIES;

/** Error boundary that catches render errors in page content and shows a
 * useful error panel instead of a blank white screen. Never suppresses the
 * error — it is displayed with the message and a retry button. */
class ErrorBoundary extends Component<{ children: React.ReactNode }, { error: Error | null }> {
  state = { error: null };
  static getDerivedStateFromError(error: Error): { error: Error } {
    return { error };
  }
  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    // eslint-disable-next-line no-console
    console.error("AdminDashboard error boundary caught:", error, errorInfo.componentStack);
  }
  render() {
    if (this.state.error) {
      return (
        <main className="p-5 sm:p-8">
          <div className="rounded-xl border border-rose-200 bg-white p-10 text-center shadow-[0_8px_20px_rgba(15,23,42,0.04)]">
            <p className="text-sm font-bold text-[#1f2430]">Workspace data failed to load</p>
            <p className="mx-auto mt-1 max-w-md text-xs text-[#77736d]">{this.state.error.message}</p>
            <button
              onClick={() => this.setState({ error: null })}
              className="mt-4 rounded-lg bg-[#3f51c5] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#3547b0]"
            >
              Retry
            </button>
          </div>
        </main>
      );
    }
    return this.props.children;
  }
}

function readThreshold() {
  try {
    const value = Number(localStorage.getItem(attendanceThresholdKey) ?? defaultAttendanceThreshold);
    return Number.isFinite(value) ? value : defaultAttendanceThreshold;
  } catch {
    return defaultAttendanceThreshold;
  }
}

function formatPercent(value: number) {
  return `${Number(value).toFixed(1)}%`;
}

/**
 * Render the genuine database error (code + details + hint) instead of a
 * bare generic message, and mirror the full object to the console for
 * diagnosis. Never invents or hides failure information.
 */
function describeAcademyError(err: unknown, fallback: string): string {
  if (err instanceof AcademyError) {
    const parts = [err.message];
    if (err.dbCode) parts.push(`code ${err.dbCode}`);
    if (err.details) parts.push(err.details.slice(0, 300));
    // eslint-disable-next-line no-console
    console.error("Supabase operation failed:", err);
    return parts.join(" — ");
  }
  // eslint-disable-next-line no-console
  console.error("Operation failed:", err);
  return err instanceof Error ? err.message : fallback;
}

// ---------------------------------------------------------------------------
// Real academy dataset (Supabase via @/lib/academic; no mock data).
// Every admin page below reads through useAcademyDataset(), which exposes
// loading / error(+retry) / empty states explicitly. A failed query never
// renders as zero, and an empty database never renders sample rows.
// ---------------------------------------------------------------------------

function AcademyLoadingPanel({ label }: { label: string }) {
  return <BrandLoader title="Loading" detail={`Getting the ${label} from the database.`} />;
}

function AcademyErrorPanel({ error, onRetry }: { error: AcademyError; onRetry: () => void }) {
  return (
    <main className="p-5 sm:p-8">
      <div className="rounded-xl border border-rose-200 bg-white p-10 text-center shadow-[0_8px_20px_rgba(15,23,42,0.04)]">
        <p className="text-sm font-bold text-[#1f2430]">Unable to load workspace data</p>
        <p className="mx-auto mt-1 max-w-md text-xs text-[#77736d]">{error.message}</p>
        <button onClick={onRetry} className="mt-4 rounded-lg bg-[#3f51c5] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#3547b0]">
          Retry
        </button>
      </div>
    </main>
  );
}

interface AcademyDataset {
  snapshot: AcademySnapshot | null;
  isLoading: boolean;
  error: AcademyError | null;
  retry: () => void;
  actorId: string | null;
  today: string;
  rows: AttendanceRecord[];
  studentRecords: (threshold: number) => StudentRecord[];
  submissions: FacultySubmission[];
  directory: DirectoryEntry[];
  facultyCount: number | null;
  empty: boolean;
}

function describeSchedule(c: { day: string | null; start_time: string | null; end_time: string | null; room: string | null }): string {
  return scheduleLine({ day: c.day, startTime: c.start_time, endTime: c.end_time, room: c.room });
}

function buildSubmissions(snapshot: AcademySnapshot): FacultySubmission[] {
  const dirMap = new Map(snapshot.directory.map((d) => [d.id, d]));
  const subjects = new Map(snapshot.subjects.map((s) => [s.id, s]));
  const rosterCount = new Map<string, number>();
  for (const [classId, roster] of snapshot.rosters) rosterCount.set(classId, roster.length);
  const sessionsByClass = new Map<string, typeof snapshot.sessions>();
  for (const s of snapshot.sessions) {
    const list = sessionsByClass.get(s.class_id) ?? [];
    list.push(s);
    sessionsByClass.set(s.class_id, list);
  }
  for (const list of sessionsByClass.values()) list.sort((a, b) => (a.attendance_date ?? "") < (b.attendance_date ?? "") ? 1 : -1);
  const recordedBySession = new Map<string, Set<string>>();
  for (const r of snapshot.records) {
    let set = recordedBySession.get(r.session_id);
    if (!set) {
      set = new Set<string>();
      recordedBySession.set(r.session_id, set);
    }
    set.add(r.student_id);
  }
  const reportedIds = new Set(snapshot.reports.map((r) => r.session_id));
  const reportedAtBySession = new Map(snapshot.reports.map((r) => [r.session_id, r.reported_at ?? null]));
  return snapshot.classes.map((c) => {
    const sessions = (sessionsByClass.get(c.id) ?? []).sort((a, b) => (a.attendance_date ?? "") < (b.attendance_date ?? "") ? 1 : -1);
    const reported = sessions.filter((s) => reportedIds.has(s.id));
    const latestReported = reported[0] ?? null;
    const latest = sessions[0] ?? null;
    const reference = latestReported ?? latest;
    // Assignment comes only from the link table (c.instructor_id resolved by
    // loadSnapshot). Never fall back to created_by: unlinked classes are
    // genuinely unassigned.
    const instructorId = c.instructor_id ?? null;
    const submittedStamp = latestReported ? reportedAtBySession.get(latestReported.id) ?? null : null;
    return {
      faculty: (instructorId && dirMap.get(instructorId)?.name) || "Unassigned",
      subject: subjects.get(c.subject_id)?.subject_name ?? "",
      subjectCode: subjects.get(c.subject_id)?.subject_code ?? "",
      classId: c.id,
      sessionId: reference?.id ?? null,
      cn: c.cn ?? "",
      year: (c.year_level ?? "") as YearLevel,
      set: (c.set_name ?? "") as unknown as SetName,
      room: c.room ?? "",
      schedule: describeSchedule(c),
      academicYear: (c.academic_year ?? "") as AcademicYear,
      semester: (c.semester ?? "") as Semester,
      term: "" as unknown as Term,
      // Saving attendance sends it to the admin, so any saved session counts as submitted.
      submissionStatus: latestReported || latest ? "Submitted" : "Not Started",
      expectedStudents: rosterCount.get(c.id) ?? 0,
      studentsRecorded: reference ? (recordedBySession.get(reference.id)?.size ?? 0) : 0,
      dateSubmitted: submittedStamp ? submittedStamp.slice(0, 10) : latestReported?.attendance_date ?? "—",
    } as FacultySubmission & { classId: string; sessionId: string | null; subjectCode: string };
  });
}

function useAcademyDataset(): AcademyDataset {
  const { user: authUser } = useAuth();
  const academy = useAdminAcademy();
  const snapshot = academy.snapshot;

  // Bridge sync-cache mutations (create/import/assign) to react-query: after
  // any mutation, refreshAll() now busts the academy queries so the fresh
  // snapshot re-syncs the cache immediately — no navigation or restart.
  const invalidateRef = useRef(academy.invalidate);
  invalidateRef.current = academy.invalidate;
  useEffect(() => {
    return registerAcademyRefresher(() => invalidateRef.current());
  }, []);

  useEffect(() => {
    if (!snapshot) return;
    const dirMap = new Map(snapshot.directory.map((d) => [d.id, d]));
    syncClassOfferingsCache({
      classes: snapshot.classes,
      subjects: snapshot.subjects,
      rosters: snapshot.rosters,
      directory: dirMap,
      caps: snapshot.caps,
    });
    setRealDirectoryCache(
      snapshot.directory.map((d) => ({
        id: d.id,
        name: d.name,
        role: d.role === "Administrator" ? "Administrator" as const : "Instructor" as const,
      }))
    );
  }, [snapshot]);

  const derived = useMemo(() => {
    if (!snapshot) {
      return { rows: [] as AttendanceRecord[], triples: [] as Array<{ student_id: string; status: string | null; sessionDate: string | null }>, submissions: [] as FacultySubmission[] };
    }
    const dirMap = new Map(snapshot.directory.map((d) => [d.id, d]));
    const rows = toAdminRows(snapshot, dirMap);
    const sessionDate = new Map(snapshot.sessions.map((s) => [s.id, s.attendance_date ?? null]));
    const triples = snapshot.records.map((r) => ({
      student_id: r.student_id,
      status: r.status,
      sessionDate: sessionDate.get(r.session_id) ?? null,
    }));
    return { rows, triples, submissions: buildSubmissions(snapshot) };
  }, [snapshot]);

  const today = useMemo(() => todayKey(), []);
  const studentRecords = useMemo(() => {
    return (threshold: number): StudentRecord[] =>
      snapshot
        ? toStudentRecords(enrolledStudents(snapshot.students, snapshot.rosters, snapshot.classes.map((c) => c.id)), derived.triples, threshold, today, {
            classes: snapshot.classes,
            rosters: snapshot.rosters,
          })
        : [];
  }, [snapshot, derived, today]);

  const facultyCount = useMemo(() => {
    if (!snapshot || !snapshot.directoryOk) return null;
    return snapshot.directory.filter((d) => {
      const role = String(d.role ?? "").toLowerCase();
      return role === "admin" || role === "administrator" || role === "instructor";
    }).length;
  }, [snapshot]);

  const empty = !!snapshot && snapshot.classes.length === 0 && snapshot.students.length === 0 && snapshot.sessions.length === 0;

  return {
    snapshot,
    isLoading: academy.isLoading,
    error: academy.error,
    retry: academy.retry,
    actorId: authUser?.id ?? null,
    today,
    rows: derived.rows,
    studentRecords,
    submissions: derived.submissions,
    directory: snapshot?.directory ?? [],
    facultyCount,
    empty,
  };
}

/** Gate wrapper: loading / error(+retry) states render here, never as zeros. */
function AcademyGate({ dataset, children }: { dataset: AcademyDataset; children: React.ReactNode }) {
  if (dataset.isLoading) return <AcademyLoadingPanel label="workspace data" />;
  if (dataset.error) return <AcademyErrorPanel error={dataset.error} onRetry={dataset.retry} />;
  return <>{children}</>;
}

function StatusPill({ status }: { status: string }) {
  return (
    <span className={`rounded-full px-2 py-1 text-[10px] font-bold ${statusColors[status] ?? "bg-slate-100 text-slate-600"}`}>
      {status}
    </span>
  );
}

function Header({ title, description, badge }: { title: string; description: string; badge?: string }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="font-display"><LineReveal lines={[title]} /></h1>
        <Reveal delay={0.15} y={10}><p className="mt-2 max-w-2xl text-sm text-[#64708a]">{description}</p></Reveal>
      </div>
      {badge ? (
        <span className="inline-flex items-center gap-2 rounded-full border border-[#d1fae5] bg-[#ecfdf3] px-3 py-1 text-[11px] font-semibold text-[#047857]">
          <span className="pro-live" style={{ width: 6, height: 6 }} /> {badge}
        </span>
      ) : null}
    </div>
  );
}

const STICKER_BY_LABEL: Array<[RegExp, StickerName]> = [
  [/rate|overall/i, "chart"], [/present/i, "present"], [/late/i, "late"], [/absent/i, "absent"], [/risk/i, "risk"],
  [/faculty/i, "faculty"], [/admin/i, "shield"], [/respondent|response/i, "chat"], [/student/i, "students"], [/class|subject/i, "books"],
];
function StatCard({ label, value, detail, sticker }: { label: string; value: string; detail: string; icon?: unknown; color?: string; sticker?: StickerName }) {
  const name = sticker ?? STICKER_BY_LABEL.find(([re]) => re.test(label))?.[1] ?? "chart";
  return (
    <div className="pro-card pro-card-lift flex items-start justify-between gap-3 p-5">
      <div className="min-w-0">
        <p className="text-[13px] font-medium text-[#6b7194]">{label}</p>
        <strong className="pro-num mt-2 block text-[30px] leading-none text-[#1d2148]">{value}</strong>
        <span className="mt-2 block text-xs text-[#8b90ad]">{detail}</span>
      </div>
      <Sticker name={name} size={56} className="shrink-0" />
    </div>
  );
}

const adminSidebarCollapsedKey = "rmmc-admin-sidebar-collapsed";

function Sidebar({ open, close, collapsed, toggleCollapse }: { open: boolean; close: () => void; collapsed: boolean; toggleCollapse: () => void }) {
  const location = useLocation();
  const { user: sidebarUser } = useAuth();
  const isTopAdmin = isTopAdminUser(sidebarUser);
  const nav = useMemo(() => navAll.filter((item) => !item.topAdminOnly || isTopAdmin), [isTopAdmin]);
  const [hoverExpanded, setHoverExpanded] = useState(false);
  const collapseTimer = useRef<number | null>(null);
  useEffect(() => () => { if (collapseTimer.current !== null) window.clearTimeout(collapseTimer.current); }, []);
  const handleSidebarEnter = () => { if (collapseTimer.current !== null) { window.clearTimeout(collapseTimer.current); collapseTimer.current = null; } setHoverExpanded(true); };
  const handleSidebarLeave = () => { if (collapseTimer.current !== null) window.clearTimeout(collapseTimer.current); collapseTimer.current = window.setTimeout(() => setHoverExpanded(false), 220); };
  const effectiveCollapsed = collapsed && !hoverExpanded;
  const activeIndex = Math.max(0, nav.findIndex((item) => location.pathname === item.path || (item.path === "/dashboard" && location.pathname === "/admin")));

  return (
    <>
      <div className={`fixed inset-0 z-30 bg-black/40 md:hidden ${open ? "opacity-100" : "pointer-events-none opacity-0"}`} onClick={close} />
      <aside
        onMouseEnter={handleSidebarEnter}
        onMouseLeave={handleSidebarLeave}
        className={`fixed inset-y-0 left-0 z-40 flex w-[240px] flex-col bg-[#20201b] text-white transition-transform duration-300 md:sticky md:top-0 md:h-screen md:shrink-0 md:translate-x-0 md:transition-[width] md:duration-300 ${effectiveCollapsed ? "md:w-[72px]" : "md:w-[240px]"} ${open ? "translate-x-0" : "-translate-x-full"}`}
      >
        <div className={`flex h-[76px] items-center gap-3 border-b border-white/10 px-5 ${effectiveCollapsed ? "md:justify-center md:px-2" : ""}`}>
          <img src="https://cdn.builder.io/api/v1/image/assets%2Fc31cf18df1f543eebfa0d17130f8be9b%2F2c2392d1e5eb4e87828a2c1080871f85?format=webp&width=800&height=1200" alt="Ramon Magsaysay Memorial Colleges seal" className="h-9 w-9 rounded-full object-cover" />
          <div className={effectiveCollapsed ? "md:hidden" : ""}>
            <strong className="font-display block text-[11px] leading-tight">Ramon Magsaysay</strong>
            <span className="text-[9px] uppercase tracking-widest text-white/50">Memorial Colleges - MI</span>
          </div>
          <button onClick={close} className="ml-auto md:hidden"><X size={18} /></button>
        </div>
        <button onClick={toggleCollapse} className="absolute right-[-11px] top-1/2 z-10 hidden h-6 w-6 -translate-y-1/2 place-items-center rounded-full border border-[#3a3b36] bg-[#20201b] text-white shadow-lg transition hover:scale-110 md:grid" aria-label={effectiveCollapsed ? "Expand sidebar" : "Collapse sidebar"}>
          <PanelLeftClose size={13} className={effectiveCollapsed ? "rotate-180" : ""} />
        </button>
        <nav className="sidebar-nav relative min-h-0 flex-1 space-y-1 overflow-y-auto px-3 py-5">
          <span aria-hidden="true" className="sidebar-active-indicator" style={{ transform: `translateY(${activeIndex * 40}px)` }} />
          {nav.map((item) => {
            const Icon = item.icon;
            const active = location.pathname === item.path || (item.path === "/dashboard" && location.pathname === "/admin");
            return (
              <Link
                key={item.path}
                to={item.path}
                onClick={close}
                title={item.label}
                className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-xs font-semibold transition ${effectiveCollapsed ? "md:justify-center md:px-2" : ""} ${active ? "bg-[#3f51c5] text-white" : "text-white/60 hover:bg-white/10 hover:text-white"}`}
              >
                <Icon size={15} />
                {!effectiveCollapsed && item.label}
              </Link>
            );
          })}
        </nav>
        <div className="border-t border-white/10 p-3">
          <button onClick={toggleCollapse} className="flex w-full items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-white/55 transition hover:bg-white/10 hover:text-white" aria-label={effectiveCollapsed ? "Expand sidebar" : "Collapse sidebar"}>
            <PanelLeftClose size={15} className={effectiveCollapsed ? "rotate-180" : ""} />
            {!effectiveCollapsed && "Collapse sidebar"}
          </button>
        </div>
      </aside>
    </>
  );
}

function PhotoOrInitials({ src, name, initials, className }: { src: string; name: string; initials: string; className: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  return src && !failed ? (
    <img src={src} alt={name} className={className} onError={() => setFailed(true)} />
  ) : (
    <>{initials}</>
  );
}
function Topbar({ openMenu, hideMenuButton, onInboxOpen, inboxOpen = false }: { openMenu: () => void; hideMenuButton?: boolean; onInboxOpen: (messageId?: string | null) => void; inboxOpen?: boolean }) {
  const navigate = useNavigate();
  const { profile: authProfile, signOut, user: authUser } = useAuth();
  const theme = useWorkspaceTheme(authUser?.id);
  const [profileOpen, setProfileOpen] = useState(false);
  const [logoutOpen, setLogoutOpen] = useState(false);
  const [globalQuery, setGlobalQuery] = useState("");
  const [adminProfile, setAdminProfile] = useState<AdminProfile>(readAdminProfile);
  const [notifOpen, setNotifOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const routeLocation = useLocation();
  // Menus close on page change, outside click and Escape — never stay stuck open.
  useEffect(() => {
    setProfileOpen(false);
    setNotifOpen(false);
  }, [routeLocation.pathname]);
  useEffect(() => {
    if (!profileOpen && !notifOpen) return;
    const onDown = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setProfileOpen(false);
        setNotifOpen(false);
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setProfileOpen(false);
        setNotifOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [profileOpen, notifOpen]);
  const [notifItems, setNotifItems] = useState(() => getNotifications(getAdminUser().id));
  const [notifUnread, setNotifUnread] = useState(() => getUnreadNotificationCount(getAdminUser().id));
  const [inboxUnread, setInboxUnread] = useState(() => getUnreadMessageCount(getAdminUser().id));
  const sessionUid = authUser?.id ?? null;
  const bellRemote = useRemoteBellLayer(sessionUid);
  // Header-owned remote inbox: shares the per-session batch with the overlay
  // (single network batch, no duplicates) and keeps the envelope badge live
  // while the overlay is closed via cache + realtime. Remote ids are UUIDs,
  // local ids are fake directory ids, so the two unread counts never overlap.
  const inboxRemoteHeader = useRemoteInboxLayer(sessionUid, resolveUserName);
  const remoteInboxUnread = inboxRemoteHeader.receivedItems.filter((item) => !item.isRead).length;
  const totalInboxUnread = inboxUnread + remoteInboxUnread;
  // Merged bell display: local notifications (source of truth + fallback) plus
  // opt-in remote rows for the signed-in session. No local behavior changes.
  const bellItems = mergeNotificationLists(notifItems, bellRemote.remoteItems);
  const bellUnread = bellItems.filter((item) => !item.isRead).length;

  useEffect(() => {
    void bellRemote.refresh();
  }, [bellRemote.refresh]);

  useEffect(() => {
    void inboxRemoteHeader.refresh();
  }, [inboxRemoteHeader.refresh]);

  // A fresh inbox batch may have produced bell rows (recipient-side sync):
  // follow with one bell reload so the bell badge reflects them. Bounded:
  // inbox batches are rare (mount/send/realtime/read), and bell reloads
  // never trigger inbox loads, so no loop is possible.
  useEffect(() => {
    if (!sessionUid) return;
    void bellRemote.refresh();
  }, [bellRemote.refresh, inboxRemoteHeader.receivedItems, sessionUid]);

  const refreshComms = () => {
    try {
      const userId = getAdminUser().id;
      setNotifItems(getNotifications(userId));
      setNotifUnread(getUnreadNotificationCount(userId));
      setInboxUnread(getUnreadMessageCount(userId));
    } catch {
      /* ignore */
    }
  };

  useEffect(() => {
    refreshComms();
    const handleStorage = () => {
      setGlobalQuery("");
      refreshComms();
    };
    const handleProfileUpdated = () => {
      setAdminProfile(readAdminProfile());
      refreshComms();
    };
    window.addEventListener("storage", handleStorage);
    window.addEventListener(adminProfileUpdatedEvent, handleProfileUpdated);
    window.addEventListener(notificationsUpdatedEvent, refreshComms);
    window.addEventListener(messagesUpdatedEvent, refreshComms);
    return () => {
      window.removeEventListener("storage", handleStorage);
      window.removeEventListener(adminProfileUpdatedEvent, handleProfileUpdated);
      window.removeEventListener(notificationsUpdatedEvent, refreshComms);
      window.removeEventListener(messagesUpdatedEvent, refreshComms);
    };
  }, []);

  const displayName = (authProfile?.full_name || adminProfile.name || "Administrator").trim();
  const displayPhoto = (authProfile?.avatar_url || "").trim();
  const displayEmail = authProfile?.email || adminProfile.email;
  const initials = displayName
    .split(" ")
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <header className="relative flex h-[76px] items-center justify-between border-b border-[#eee9e2] bg-white px-5 sm:px-8">
      <div className="flex items-center gap-3">
        {!hideMenuButton && (
          <button className="rounded-lg p-2 md:hidden" onClick={openMenu} aria-label="Open menu">
            <Menu size={20} />
          </button>
        )}
        <div className="flex items-center gap-2">
          <span className="hidden h-1.5 w-1.5 rounded-full bg-emerald-500 sm:block" />
        </div>
        <div className="mx-2 hidden h-6 w-px bg-[#eee9e2] sm:block" />
        <DepartmentSwitcher locked={!isTopAdminUser(authUser)} />
        <div className="hidden h-10 w-[300px] items-center gap-2 rounded-lg bg-[#faf9f7] px-3 text-xs text-[#a19c94] lg:flex">
          <Search size={15} />
          <input
            value={globalQuery}
            onChange={(event) => setGlobalQuery(event.target.value)}
            placeholder="Search students, subjects, faculty..."
            className="w-full bg-transparent outline-none"
          />
        </div>
      </div>
      <div ref={menuRef} className="relative flex items-center gap-2">
        <button
          onClick={(e) => revealThemeChange(() => theme.setChoice(theme.dark ? "light" : "dark"), { x: e.clientX, y: e.clientY })}
          className="hidden rounded-lg p-2 text-[#77736d] transition hover:bg-[#f7f3ed] sm:inline-flex"
          aria-label={theme.dark ? "Switch to light mode" : "Switch to dark mode"}
          title={theme.dark ? "Light mode" : "Dark mode"}
        >
          {theme.dark ? <Sun size={17} /> : <Moon size={17} />}
        </button>
        <CommsCenter sessionUid={sessionUid} localUserId={getAdminUser().id} onInboxOpen={onInboxOpen} inboxOpen={inboxOpen} />
        <div className="hidden items-center rounded-lg bg-[#faf9f7] px-3 py-1.5 text-right sm:block">
          <span className="block max-w-[160px] truncate text-[11px] font-bold text-[#3f51c5]">{displayName}</span>
          <span className="block text-[9px] uppercase tracking-widest text-[#8c877f]">{adminProfile.role}</span>
        </div>
        <button onClick={() => { setProfileOpen(!profileOpen); setNotifOpen(false); }} className="flex items-center gap-2 rounded-lg p-1.5 hover:bg-[#f7f3ed]">
          <div className="grid h-9 w-9 place-items-center overflow-hidden rounded-full bg-indigo-100 text-xs font-bold text-[#3f51c5]">
            <PhotoOrInitials src={displayPhoto} name={displayName} initials={initials} className="h-full w-full object-cover" />
          </div>
          <ChevronDown size={14} className="text-[#8c877f]" />
        </button>
        {profileOpen && (
          <div className="absolute right-0 top-12 z-40 w-56 overflow-hidden rounded-xl border border-[#ebe7e1] bg-white shadow-xl">
            <div className="border-b border-[#f0ece7] bg-[#faf9f7] px-4 py-3">
              <div className="flex items-center gap-3">
                <div className="grid h-10 w-10 place-items-center overflow-hidden rounded-full bg-indigo-100 text-xs font-bold text-[#3f51c5]">
<PhotoOrInitials src={displayPhoto} name={displayName} initials={initials} className="h-full w-full object-cover" />
                </div>
                <div className="min-w-0">
                  <strong className="block truncate text-xs">{displayName}</strong>
                  <span className="block truncate text-[10px] text-[#77736d]">{displayEmail}</span>
                </div>
              </div>
            </div>
            <div className="p-2">
              <Link to="/admin/profile" onClick={() => setProfileOpen(false)} className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs hover:bg-[#f7f3ed]"><UserRound size={14} className="text-[#8c877f]" /> View my profile</Link>
              <Link to="/settings" onClick={() => setProfileOpen(false)} className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs hover:bg-[#f7f3ed]"><Settings size={14} className="text-[#8c877f]" /> Account settings</Link>
              <div className="my-2 border-t border-[#f0ece7]" />
              <button onClick={() => { setProfileOpen(false); setLogoutOpen(true); }} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs text-rose-600 hover:bg-rose-50">Sign out</button>
            </div>
          </div>
        )}
        {logoutOpen && createPortal(
          <div role="dialog" aria-modal="true" className="fixed inset-0 z-[400] grid place-items-center bg-[#111216]/60 p-5">
            <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl">
              <h2 className="font-display text-lg font-bold">Log out?</h2>
              <p className="mt-2 text-sm text-[#77736d]">You will be returned to the login screen.</p>
              <div className="mt-5 flex justify-end gap-2">
                <button onClick={() => setLogoutOpen(false)} className="rounded-lg border border-[#ebe7e1] px-3 py-2 text-xs font-semibold">Cancel</button>
                <button
                  onClick={async () => {
                    setLogoutOpen(false);
                    await signOut();
                    navigate("/login");
                    toast.success("Signed out");
                  }}
                  className="rounded-lg bg-[#3f51c5] px-3 py-2 text-xs font-semibold text-white"
                >
                  Confirm
                </button>
              </div>
            </div>
          </div>
        , document.body)}
      </div>
    </header>
  );
}

function DashboardHome() {
  const academy = useAcademyDataset();
  const summary = useMemo(() => {
    if (!academy.snapshot) {
      return { totalStudents: 0, totalClasses: 0, presentToday: 0, lateToday: 0, absentToday: 0, attendanceRate: 0, pendingAttendance: 0, submittedCount: 0, pendingCount: 0, notStartedCount: 0, recordedTotal: 0 };
    }
    const snap = academy.snapshot;
    const todayIds = new Set(snap.sessions.filter((s) => s.attendance_date === academy.today).map((s) => s.id));
    const tally = tallyStatuses(snap.records.filter((r) => todayIds.has(r.session_id)).map((r) => r.status));
    const submitted = academy.submissions.filter((s) => s.submissionStatus === "Submitted").length;
    const pending = academy.submissions.filter((s) => s.submissionStatus === "Pending").length;
    const notStarted = academy.submissions.filter((s) => s.submissionStatus === "Not Started").length;
    return {
      totalStudents: enrolledStudents(snap.students, snap.rosters, snap.classes.map((c) => c.id)).length,
      totalClasses: snap.classes.length,
      presentToday: tally.present,
      lateToday: tally.late,
      absentToday: tally.absent,
      attendanceRate: attendancePercentage(tally),
      pendingAttendance: pending + notStarted,
      submittedCount: submitted,
      pendingCount: pending,
      notStartedCount: notStarted,
      recordedTotal: tally.total,
    };
  }, [academy.snapshot, academy.submissions, academy.today]);
  const attendanceRate = summary.attendanceRate;
  const recordedTotal = summary.recordedTotal;
  const total = Math.max(recordedTotal, 1);

  // Segmented bar widths (percentages of total recorded)
  const presentPct = (summary.presentToday / total) * 100;
  const latePct = (summary.lateToday / total) * 100;
  const absentPct = (summary.absentToday / total) * 100;

  // Faculty submission breakdown from real class sessions
  const submittedCount = summary.submittedCount;
  const pendingCount = summary.pendingCount;
  const notStartedCount = summary.notStartedCount;
  const needsAttention = academy.submissions.filter(
    (s) => s.submissionStatus === "Pending" || s.submissionStatus === "Not Started"
  );



  const { profile: dashProfile } = useAuth();
  const activeDeptId = useActiveDepartmentId();
  const activeDeptName = useDepartmentName(activeDeptId);
  const firstName = ((dashProfile?.first_name || dashProfile?.full_name || "").trim().split(/\s+/)[0]) || "there";
  const part = useDayPart();
  const greeting = greetingFor(part);

  // Last 7 recorded school days (held sessions only, cancelled/future excluded by trendByDate).
  const trend = useMemo(() => {
    const snap = academy.snapshot;
    if (!snap) return [] as Array<{ label: string; rate: number; total: number }>;
    const bySession = new Map<string, Array<string | null | undefined>>();
    for (const r of snap.records) {
      const list = bySession.get(r.session_id) ?? [];
      list.push(r.status);
      bySession.set(r.session_id, list);
    }
    const tallies = new Map(Array.from(bySession.entries()).map(([id, list]) => [id, tallyStatuses(list)]));
    const to = academy.today;
    const fromDate = new Date(`${to}T00:00:00`);
    fromDate.setDate(fromDate.getDate() - 30);
    const from = fromDate.toISOString().slice(0, 10);
    return trendByDate(snap.sessions, tallies, from, to, to)
      .slice(-7)
      .map((p) => ({
        label: new Date(`${p.date}T00:00:00`).toLocaleDateString("en-PH", { month: "short", day: "numeric" }),
        rate: p.rate,
        total: p.total,
      }));
  }, [academy.snapshot, academy.today]);

  const atRisk = useMemo(() => {
    if (!academy.snapshot) return [];
    try {
      return runEarlyWarning(academy.snapshot, academy.today, { threshold: readThreshold() }).atRisk.slice(0, 4);
    } catch {
      return [];
    }
  }, [academy.snapshot, academy.today]);

  const warningCounts = useMemo(() => {
    if (!academy.snapshot) return { atRisk: 0, missed: 0 };
    try {
      const ew = runEarlyWarning(academy.snapshot, academy.today, { threshold: readThreshold() });
      return { atRisk: ew.atRisk.length, missed: ew.missed.length };
    } catch {
      return { atRisk: 0, missed: 0 };
    }
  }, [academy.snapshot, academy.today]);

  const rateTone = paletteRateColor(attendanceRate, recordedTotal > 0);
  const rateLabel = recordedTotal === 0 ? "No entries yet" : attendanceRate >= 80 ? "On track" : attendanceRate >= 60 ? "Needs watching" : "Critical";
  const ring = 2 * Math.PI * 34;

  if (academy.isLoading) return <AcademyLoadingPanel label="dashboard data" />;
  if (academy.error) return <AcademyErrorPanel error={academy.error} onRetry={academy.retry} />;

  return (
    <main className="min-h-[calc(100vh-76px)] p-5 sm:p-8">

      {/* Hero banner with picture */}
      <section className="pro-hero" data-part={part}>
        <HeroScene part={part} />
        <div className="relative z-10 flex min-h-[340px] flex-col justify-between gap-8 p-7 pb-20 sm:p-10 sm:pb-20">
          <div className="flex flex-wrap items-center gap-2">
            <span className="pro-chip"><span className="pro-live" /> Live data</span>
            <LiveClockChip />
            <span className="pro-chip"><Building2 size={14} /> {activeDeptId ? activeDeptName || "Department" : "All departments"}</span>
          </div>
          <div className="max-w-2xl">
            <h1 className="pro-hero-title">
              <LineReveal lines={[`${greeting},`, <span key="n" className="pro-serif" style={{ fontSize: "1.12em" }}>{firstName}.</span>]} />
            </h1>
            <Reveal delay={0.35}>
              <p className="mt-4 max-w-lg text-[15px] leading-7 text-white/75">
                {recordedTotal > 0
                  ? `${recordedTotal} attendance entries recorded today across ${summary.totalClasses} ${summary.totalClasses === 1 ? "class" : "classes"}.`
                  : `No attendance recorded yet today. ${pendingCount + notStartedCount} class ${pendingCount + notStartedCount === 1 ? "session is" : "sessions are"} waiting on instructors.`}
              </p>
            </Reveal>
            <Reveal delay={0.5}>
              <div className="mt-6 flex flex-wrap gap-3">
                <Link to="/monitoring" className="pro-btn pro-btn-light"><Activity size={16} weight="bold" /> Open monitoring</Link>
                <Link to="/analytics" className="pro-btn pro-btn-ghost">View analytics <ArrowRight size={15} weight="bold" /></Link>
              </div>
            </Reveal>
          </div>
        </div>
        <CampusBuddy
          role="admin"
          name={firstName}
          part={part}
          userKey={dashProfile?.id ?? ""}
          facts={{ pendingClasses: pendingCount + notStartedCount, atRiskStudents: warningCounts.atRisk, missedClasses: warningCounts.missed }}
        />
      </section>

      {/* KPI cards, overlapping the banner */}
      <div className="relative z-10 -mt-10 grid gap-4 px-0 sm:px-6 md:grid-cols-2 xl:grid-cols-4">
        <Reveal delay={0.1}>
          <div className="pro-card pro-card-lift flex h-full items-center gap-5 p-5">
            <svg width="84" height="84" viewBox="0 0 84 84" className="shrink-0 -rotate-90">
              <circle cx="42" cy="42" r="34" fill="none" stroke="#eceef6" strokeWidth="9" />
              <motion.circle
                cx="42" cy="42" r="34" fill="none" stroke={rateTone} strokeWidth="9" strokeLinecap="round"
                strokeDasharray={ring}
                initial={{ strokeDashoffset: ring }}
                whileInView={{ strokeDashoffset: ring * (1 - attendanceRate / 100) }}
                viewport={{ once: true }}
                transition={{ duration: 1.4, ease: [0.22, 1, 0.36, 1] }}
              />
            </svg>
            <div className="min-w-0">
              <p className="pro-eyebrow text-[#64708a]">Attendance today</p>
              <p className="pro-num mt-1 text-[32px] leading-none text-[#0f1b33]"><CountUp value={attendanceRate} suffix="%" /></p>
              <span className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold" style={{ color: rateTone }}>
                <span className="h-1.5 w-1.5 rounded-full" style={{ background: rateTone }} /> {rateLabel}
              </span>
            </div>
          </div>
        </Reveal>
        {[
          { label: "Students", value: summary.totalStudents, sub: "In a class", sticker: "students" as StickerName, to: "/students" },
          { label: "Faculty", value: academy.facultyCount ?? 0, sub: academy.facultyCount === null ? "Directory unavailable" : "Instructors & admins", sticker: "faculty" as StickerName, to: "/people" },
          { label: "Active classes", value: summary.totalClasses, sub: "Class offerings", sticker: "books" as StickerName, to: "/courses" },
        ].map(({ label, value, sub, sticker, to }, i) => (
          <Reveal key={label} delay={0.18 + i * 0.08}>
            <Link to={to} className="pro-card pro-card-lift flex h-full items-start justify-between gap-4 p-5">
              <div>
                <p className="pro-eyebrow text-[#64708a]">{label}</p>
                <p className="pro-num mt-2 text-[32px] leading-none text-[#0f1b33]"><CountUp value={Number(value) || 0} /></p>
                <p className="mt-2 text-xs text-[#64708a]">{sub}</p>
              </div>
              <Sticker name={sticker} size={58} className="shrink-0" />
            </Link>
          </Reveal>
        ))}
      </div>

      {academy.empty && (
        <Reveal>
          <div className="pro-card mt-6 p-6 text-center">
            <p className="text-sm font-semibold text-[#0f1b33]">No classes, students, or attendance sessions yet</p>
            <p className="mx-auto mt-1 max-w-md text-xs text-[#64708a]">Create a class or import a roster to get started. Figures on this page update automatically once genuine records exist.</p>
          </div>
        </Reveal>
      )}

      {/* Attendance trend (full width) */}
      <div className="mt-6">
        <Reveal>
          <section className="pro-card h-full p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="pro-eyebrow text-[#64708a]">Attendance trend</p>
                <h2 className="mt-1 text-lg text-[#0f1b33]">Last {trend.length || 7} recorded days</h2>
              </div>
              <Link to="/analytics" className="inline-flex items-center gap-1 text-xs font-semibold text-[#2b4bd8] hover:underline">Full analytics <ArrowUpRight size={13} weight="bold" /></Link>
            </div>
            <div className="mt-5 h-[230px]">
              {trend.length === 0 ? (
                <div className="grid h-full place-items-center rounded-xl border border-dashed border-[#e3e8f0] text-xs text-[#64708a]">No recorded sessions in the last 30 days.</div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={trend} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <defs>
                      <linearGradient id="dash-area" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0" stopColor="#4b5bdc" stopOpacity={0.3} />
                        <stop offset="1" stopColor="#4b5bdc" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid {...CHART.grid} />
                    <XAxis dataKey="label" tickLine={false} axisLine={false} tick={CHART.axisTick} />
                    <YAxis domain={[0, 100]} tickLine={false} axisLine={false} tick={CHART.axisTick} unit="%" width={44} />
                    <Tooltip
                      cursor={{ stroke: "#c7d2fe" }}
                      contentStyle={CHART.tooltip.contentStyle}
                      formatter={(v: number, _n, item) => [`${v}% (${(item?.payload as { total?: number })?.total ?? 0} entries)`, "Present"]}
                    />
                    <Area type="monotone" dataKey="rate" stroke="#4b5bdc" strokeWidth={3} fill="url(#dash-area)" animationDuration={1200} dot={{ r: 4, fill: "#fff", stroke: "#4b5bdc", strokeWidth: 2.5 }} activeDot={{ r: 5 }} />
                  </AreaChart>
                </ResponsiveContainer>
              )}
            </div>
          </section>
        </Reveal>
      </div>

      {/* Quick actions */}
      <Reveal>
        <div className="mt-6">
          <p className="pro-eyebrow text-[#64708a]">Quick actions</p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {[
              { label: "Class calendar", sub: "Who took attendance this week", path: "/calendar", sticker: "clipboard" as StickerName },
              { label: "Monitoring", sub: "Live class status", path: "/monitoring", sticker: "monitor" as StickerName },
              { label: "Reports", sub: "Generate summaries", path: "/reports", sticker: "reports" as StickerName },
              { label: "Attendance risk", sub: "Threshold review", path: "/risk", sticker: "target" as StickerName },
            ].map(({ label, sub, path, sticker }) => (
              <Link key={path} to={path} className="pro-action">
                <span className="flex items-center gap-3">
                  <Sticker name={sticker} size={46} />
                  <span>
                    <span className="block text-sm font-semibold text-[#0f1b33]">{label}</span>
                    <span className="block text-xs text-[#64708a]">{sub}</span>
                  </span>
                </span>
                <ArrowUpRight size={18} weight="bold" className="go" />
              </Link>
            ))}
          </div>
        </div>
      </Reveal>
    </main>
  );
}

function MonitoringPage() {
  const academy = useAcademyDataset();
  const snapshot = academy.snapshot;
  const directory = useMemo(() => new Map((snapshot?.directory ?? []).map((d) => [d.id, d])), [snapshot]);
  if (academy.error) return <AcademyErrorPanel error={academy.error} onRetry={academy.retry} />;
  if (academy.isLoading || !snapshot) return <AcademyLoadingPanel label="monitoring data" />;
  return <MonitoringView snapshot={snapshot} directory={directory} today={academy.today} threshold={readThreshold()} />;
}

function CalendarPage() {
  const academy = useAcademyDataset();
  if (academy.error) return <AcademyErrorPanel error={academy.error} onRetry={academy.retry} />;
  if (academy.isLoading || !academy.snapshot) return <AcademyLoadingPanel label="class calendar" />;
  return (
    <main className="p-5 sm:p-8">
      <GlyphHeader glyph={GlyphCalendar} accent="#f2b632" title="Class Calendar">One week of the register: every class against its class days. Open a taken day to see who was there.</GlyphHeader>
      <ClassCalendar snapshot={academy.snapshot} today={academy.today} />
    </main>
  );
}


const STUDENTS_PAGE_SIZE = 10;

function StudentsPage() {
  const academy = useAcademyDataset();
  const records = useMemo(() => academy.studentRecords(readThreshold()), [academy]);
  if (academy.isLoading) return <AcademyLoadingPanel label="student records" />;
  if (academy.error || !academy.snapshot) return <AcademyErrorPanel error={academy.error as AcademyError} onRetry={academy.retry} />;
  return (
    <main className="p-5 sm:p-8">
      <GlyphHeader glyph={GlyphRoll} accent="#8ea2ff" title="Students">Every enrolled student, with absences counted per subject. Open a student to see each subject date by date.</GlyphHeader>
      <StudentsDirectory snapshot={academy.snapshot} records={records} today={academy.today} />
    </main>
  );
}

function StudentDetailModal({ student, onClose }: { student: StudentRecord; onClose: () => void }) {
  const academy = useAcademyDataset();
  const studentRecords = useMemo(
    () => academy.rows.filter((record) => record.studentId === student.studentId),
    [academy.rows, student.studentId]
  );
  const subjectStats = Object.entries(
    studentRecords.reduce<Record<string, { total: number; present: number; late: number; absent: number; excused: number }>>((acc, record) => {
      if (!acc[record.subjectCode]) {
        acc[record.subjectCode] = { total: 0, present: 0, late: 0, absent: 0, excused: 0 };
      }
      acc[record.subjectCode].total += 1;
      if (record.status === "Present") acc[record.subjectCode].present += 1;
      if (record.status === "Late") acc[record.subjectCode].late += 1;
      if (record.status === "Absent") acc[record.subjectCode].absent += 1;
      if (record.status === "Excused") acc[record.subjectCode].excused += 1;
      return acc;
    }, {})
  ).map(([subject, values]) => ({
    subject,
    rate: values.total ? Math.round(((values.present + values.late) / values.total) * 100) : 0,
    present: values.present,
    late: values.late,
    absent: values.absent,
    excused: values.excused,
  }));

  const recent = [...studentRecords].slice(-5).reverse();

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-[#111216]/60 p-4">
      <div className="max-h-[88vh] w-full max-w-6xl overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#3f51c5]">Student Detail</p>
            <h2 className="mt-2 font-display text-2xl font-extrabold">{student.name}</h2>
          </div>
          <button onClick={onClose} className="rounded-lg border border-[#ebe7e1] px-2 py-1 text-xs">Close</button>
        </div>

        <div className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-5">
          <InfoBlock label="Student ID" value={student.studentId} />
          <InfoBlock label="Program" value={student.program || "—"} />
          <InfoBlock label="Year" value={student.year || "—"} />
          <InfoBlock label="Set" value={student.set || "—"} />
          <InfoBlock label="Overall Attendance" value={formatPercent(student.attendanceRate)} />
        </div>

        <div className="mt-6 grid gap-4 md:grid-cols-4">
          <StatMini label="Present" value={String(student.present)} color="#22c55e" />
          <StatMini label="Late" value={String(student.late)} color="#f59e0b" />
          <StatMini label="Absent" value={String(student.absent)} color="#ef4444" />
          <StatMini label="Excused" value={String(student.excused)} color="#38bdf8" />
        </div>

        <div className="mt-8 grid gap-6 lg:grid-cols-[0.9fr_1.1fr]">
          <section className="rounded-xl border border-[#ebe7e1] bg-[#faf9f7] p-5">
            <h3 className="font-display text-sm font-bold">Attendance by Subject</h3>
            <div className="mt-4 space-y-3">
              {subjectStats.map((item) => (
                <div key={item.subject}>
                  <div className="mb-1 flex items-center justify-between text-xs">
                    <span>{item.subject}</span>
                    <b>{item.rate}%</b>
                  </div>
                  <div className="h-2 rounded-full bg-white">
                    <div className="h-2 rounded-full bg-[#3f51c5]" style={{ width: `${Math.max(8, item.rate)}%` }} />
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-xl border border-[#ebe7e1] bg-white p-5">
            <h3 className="font-display text-sm font-bold">Recent attendance</h3>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b text-[10px] uppercase tracking-wider text-[#9c968e]">
                    <th className="p-2">Date</th>
                    <th className="p-2">Subject</th>
                    <th className="p-2">Status</th>
                    <th className="p-2">Remarks</th>
                  </tr>
                </thead>
                <tbody>
                  {recent.map((item) => (
                    <tr key={`${item.id}-${item.date}`} className="border-b border-[#f0ece7]">
                      <td className="p-2">{item.date}</td>
                      <td className="p-2">{item.subject}</td>
                      <td className="p-2"><StatusPill status={item.status} /></td>
                      <td className="p-2">{item.remarks}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

/** Shown to the top admin when the page is outside their home department. */
function ViewOnlyBanner({ activeId, homeId }: { activeId: string | null; homeId: string | null }) {
  const activeName = useDepartmentName(activeId);
  const homeName = useDepartmentName(homeId);
  return (
    <div className="mx-4 mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#eef0fc] px-4 py-3 text-xs text-[#2c3263] sm:mx-8">
      <p>
        <strong>View only.</strong>{" "}
        {activeId ? `You're looking at ${activeName || "another department"}. Its department head makes the changes.` : "You're looking at all departments together."}
      </p>
      {homeId && (
        <button onClick={() => setActiveDepartmentId(homeId)} className="rounded-[10px] bg-white px-3 py-1.5 font-bold text-[#3f51c5] ring-1 ring-[#d5dbf7]">
          Go to {homeName || "your department"} to make changes
        </button>
      )}
    </div>
  );
}

function CampusOverviewRoute() {
  const academy = useAcademyDataset();
  const people = usePeople();
  const departments = useDepartmentList();
  const navigate = useNavigate();
  const { user } = useAuth();
  const requests = useQuery({ queryKey: ["departments", "requests"], queryFn: () => fetchPendingRequests(supabaseClient), staleTime: 10_000 });
  const snapshot = academy.snapshot;
  const directory = useMemo(() => new Map((snapshot?.directory ?? []).map((d) => [d.id, d])), [snapshot]);
  if (academy.error) return <AcademyErrorPanel error={academy.error} onRetry={academy.retry} />;
  if (academy.isLoading || !snapshot) return <AcademyLoadingPanel label="campus overview" />;
  return (
    <CampusOverview
      snapshot={snapshot}
      directory={directory}
      departments={departments}
      people={people.data ?? []}
      today={academy.today}
      threshold={readThreshold()}
      pendingRequests={requests.data?.length ?? 0}
      homeId={homeDepartmentId(user)}
      onOpenDepartment={(id) => setActiveDepartmentId(id)}
      onOpenRequests={() => navigate("/departments")}
    />
  );
}

function SubjectPage() {
  const dataset = useAcademyDataset();
  const { user: subjectUser } = useAuth();
  const { canEdit } = useCanEditActiveDepartment(subjectUser);
  const [showCreate, setShowCreate] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [focusId, setFocusId] = useState<string | null>(null);
  const snapshot = dataset.snapshot;

  const classes: ClassOffering[] = useMemo(() => {
    if (!snapshot) return [];
    const subjects = new Map(snapshot.subjects.map((s) => [s.id, s]));
    const dirMap = new Map(snapshot.directory.map((d) => [d.id, d]));
    return snapshot.classes.map((c) => {
      const roster = snapshot.rosters.get(c.id) ?? [];
      const enriched = enrichClass(c, subjects as Map<string, DbSubject>, dirMap as Map<string, DirectoryEntry>, roster.length);
      return {
        id: enriched.id,
        subjectCode: enriched.subjectCode,
        subjectName: enriched.subjectName,
        cn: enriched.cn,
        academicYear: enriched.academicYear,
        semester: enriched.semester,
        yearLevel: enriched.yearLevel,
        set: enriched.set,
        room: enriched.room,
        day: enriched.day,
        startTime: enriched.startTime,
        endTime: enriched.endTime,
        studentIds: roster.map((s) => s.student_number),
        instructorId: enriched.instructorId,
        instructorName: enriched.instructorName,
        assignmentCode: enriched.assignmentCode,
        assignmentCodeStatus: enriched.assignmentCodeStatus,
        assignmentStatus: enriched.assignmentStatus,
      };
    });
  }, [snapshot]);

  const rosterOf = useCallback(
    (classId: string): RosterStudent[] =>
      (snapshot?.rosters.get(classId) ?? []).map((s) => ({ id: s.id, studentNumber: s.student_number, name: s.full_name })),
    [snapshot],
  );
  const clearFocus = useCallback(() => setFocusId(null), []);

  if (dataset.error) return <AcademyErrorPanel error={dataset.error} onRetry={dataset.retry} />;
  if (dataset.isLoading || !snapshot) return <AcademyLoadingPanel label="classes" />;

  return (
    <>
      <ClassesWorkspace
        readOnly={!canEdit}
        classes={classes}
        rosterOf={rosterOf}
        actorId={dataset.actorId}
        onCreate={() => setShowCreate(true)}
        onImport={() => setShowImport(true)}
        focusClassId={focusId}
        onFocusHandled={clearFocus}
      />
      {showCreate && <CreateClassModal onClose={() => setShowCreate(false)} onCreated={(id) => setFocusId(id)} />}
      {showImport && <ImportClassesModal onClose={() => setShowImport(false)} onImported={() => {}} />}
    </>
  );
}

function CreateClassModal({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const { user: authUser } = useAuth();
  const [form, setForm] = useState({
    subjectCode: "",
    subjectName: "",
    cn: "",
    academicYear: currentAcademicYear(),
    semester: "1st Semester",
    yearLevel: "3rd Year",
    set: "C",
    room: "",
    day: "Friday",
    startTime: "1:00 PM",
    endTime: "4:00 PM",
  });
  const update = (field: keyof typeof form, value: string) => setForm((current) => ({ ...current, [field]: value }));
  const [saving, setSaving] = useState(false);
  const [stageMessage, setStageMessage] = useState("");

  // Student roster import state
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [readingFile, setReadingFile] = useState(false);
  const [fileError, setFileError] = useState("");
  const [parsedStudents, setParsedStudents] = useState<Array<{ studentId: string; studentName: string; program?: string; yearLevel?: string }>>([]);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const processFile = async (file: File) => {
    setFileError("");
    setReadingFile(true);
    setSelectedFile(file);
    try {
      const { rows } = await withTimeout(importClassesFromFile(file), 30_000, "Reading student roster file");
      const studentsMap = new Map<string, { studentId: string; studentName: string; program?: string; yearLevel?: string }>();
      const detectedClassInfo: Partial<typeof form> = {};

      rows.forEach((raw) => {
        const row = mapRowKeys(raw);
        const studentId = (row.studentId || "").trim();
        const studentName = (row.studentName || "").trim();
        const program = (row.program || "").trim();
        const yearLevel = (row.yearLevel || "").trim();

        // Capture class metadata if currently blank in the form
        if (!detectedClassInfo.subjectCode && row.subjectCode) {
          detectedClassInfo.subjectCode = row.subjectCode.trim();
        }
        if (!detectedClassInfo.subjectName && row.subjectName) {
          detectedClassInfo.subjectName = row.subjectName.trim();
        }
        if (!detectedClassInfo.cn && row.cn) {
          detectedClassInfo.cn = row.cn.trim();
        }
        if (!detectedClassInfo.room && row.room) {
          detectedClassInfo.room = row.room.trim();
        }

        // Validate that each imported student has a usable student number and name
        if (studentId && studentName) {
          if (!studentsMap.has(studentId)) {
            studentsMap.set(studentId, {
              studentId,
              studentName,
              program: program || undefined,
              yearLevel: yearLevel || undefined,
            });
          }
        }
      });

      const list = Array.from(studentsMap.values());
      if (list.length === 0) {
        setFileError("No student rows found. File must contain student number/ID and student name.");
        setParsedStudents([]);
      } else {
        setParsedStudents(list);
        // Autofill blank fields if detected in spreadsheet
        setForm((prev) => ({
          ...prev,
          subjectCode: prev.subjectCode || detectedClassInfo.subjectCode || "",
          subjectName: prev.subjectName || detectedClassInfo.subjectName || "",
          cn: prev.cn || detectedClassInfo.cn || "",
          room: prev.room || detectedClassInfo.room || "",
        }));
        toast.info(`Found ${list.length} student${list.length === 1 ? "" : "s"} in roster file`);
      }
    } catch (err) {
      setFileError(err instanceof Error ? err.message : "Unable to read spreadsheet.");
      setParsedStudents([]);
    } finally {
      setReadingFile(false);
    }
  };

  const removeFile = () => {
    setSelectedFile(null);
    setParsedStudents([]);
    setFileError("");
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      const ext = file.name.toLowerCase();
      if (ext.endsWith(".xlsx") || ext.endsWith(".xls") || ext.endsWith(".csv")) {
        processFile(file);
      } else {
        setFileError("Please upload an Excel (.xlsx, .xls) or CSV (.csv) file.");
      }
    }
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;

    if (!form.subjectCode.trim()) {
      toast.error("Subject code is required");
      return;
    }
    if (!form.subjectName.trim()) {
      toast.error("Subject name is required");
      return;
    }

    setSaving(true);
    setStageMessage("Creating class offering…");

    try {
      // 1. Create class using existing helper
      const created = await withTimeout(createClass(form, authUser?.id ?? null), 60_000, "Class creation");

      try {
        await logAudit(supabaseClient, {
          userId: authUser?.id ?? null,
          action: "class.create",
          description: `Created class ${form.subjectCode} – ${form.subjectName}.`,
        });
      } catch {
        /* audit is best-effort */
      }

      // 2. If student roster file is attached, link students
      if (parsedStudents.length > 0) {
        setStageMessage(`Linking ${parsedStudents.length} students to class roster…`);
        const result = await withTimeout(
          addStudentsToClass(
            created.id,
            parsedStudents.map((s) => ({
              studentId: s.studentId,
              studentName: s.studentName,
              program: s.program,
              yearLevel: s.yearLevel || form.yearLevel,
            }))
          ),
          90_000,
          "Linking student roster"
        );

        if (result.failed.length > 0) {
          const elsewhereCount = (result.elsewhere ?? []).length;
          const otherCount = result.failed.length - elsewhereCount;
          toast.warning(
            `Class created with ${result.added} student(s).` +
              (elsewhereCount > 0 ? ` ${elsewhereCount} student number(s) already belong to another department and were not added.` : "") +
              (otherCount > 0 ? ` ${otherCount} student row(s) could not be saved.` : "")
          );
        } else {
          toast.success(`Class created with ${result.added} student(s) enrolled!`);
        }
      } else {
        toast.success("Class created successfully");
      }

      onCreated(created.id);
      onClose();
    } catch (error) {
      toast.error("Unable to create class.", {
        description: describeAcademyError(error, "Unable to create class."),
      });
    } finally {
      setSaving(false);
      setStageMessage("");
    }
  };

  return (
    <div className="cm-overlay" role="dialog" aria-modal="true" aria-labelledby="cm-create-title">
      <div className="cm-sheet">
        <div className="cm-head">
          <div className="cm-head-left">
            <span className="cm-badge" aria-hidden><PhBooks size={24} weight="duotone" /></span>
            <div>
              <p className="cm-eyebrow">Curriculum management</p>
              <h2 id="cm-create-title" className="cm-title">Create a class</h2>
              <p className="cm-sub">Fill in the subject and schedule. Add the class list now or later.</p>
            </div>
          </div>
          <button type="button" onClick={onClose} disabled={saving} className="cm-x" aria-label="Close">
            <PhX size={18} weight="bold" />
          </button>
        </div>

        <div className="cm-body">
          <form id="create-class-form" onSubmit={submit}>
            <section className="cm-section">
              <div className="cm-section-head">
                <span className="cm-section-ico" aria-hidden><PhBooks size={17} weight="duotone" /></span>
                <h3 className="cm-section-title">Subject</h3>
              </div>
              <div className="cm-grid">
                <label className="cm-field">
                  <span className="cm-label">Subject code <span className="cm-req">*</span></span>
                  <input required value={form.subjectCode} onChange={(e) => update("subjectCode", e.target.value)} placeholder="e.g. CC106" className="cm-input" />
                </label>
                <label className="cm-field">
                  <span className="cm-label">Subject name <span className="cm-req">*</span></span>
                  <input required value={form.subjectName} onChange={(e) => update("subjectName", e.target.value)} placeholder="e.g. Applications Development" className="cm-input" />
                </label>
                <label className="cm-field">
                  <span className="cm-label">Class number (CN)</span>
                  <input value={form.cn} onChange={(e) => update("cn", e.target.value)} placeholder="e.g. CN 2027" className="cm-input" />
                </label>
                <label className="cm-field">
                  <span className="cm-label">Academic year</span>
                  <select value={form.academicYear} onChange={(e) => update("academicYear", e.target.value)} className="cm-input">
                    {academicYearOptions().map((y) => (
                      <option key={y} value={y}>{y}</option>
                    ))}
                  </select>
                </label>
                <label className="cm-field">
                  <span className="cm-label">Semester</span>
                  <select value={form.semester} onChange={(e) => update("semester", e.target.value)} className="cm-input">
                    <option value="1st Semester">1st Semester</option>
                    <option value="2nd Semester">2nd Semester</option>
                  </select>
                </label>
                <label className="cm-field">
                  <span className="cm-label">Year level</span>
                  <select value={form.yearLevel} onChange={(e) => update("yearLevel", e.target.value)} className="cm-input">
                    <option value="1st Year">1st Year</option>
                    <option value="2nd Year">2nd Year</option>
                    <option value="3rd Year">3rd Year</option>
                    <option value="4th Year">4th Year</option>
                  </select>
                </label>
              </div>
            </section>

            <section className="cm-section">
              <div className="cm-section-head">
                <span className="cm-section-ico" aria-hidden><PhCalendar size={17} weight="duotone" /></span>
                <h3 className="cm-section-title">Schedule and room</h3>
              </div>
              <div className="cm-grid is-4">
                <label className="cm-field">
                  <span className="cm-label">Set</span>
                  <select value={form.set} onChange={(e) => update("set", e.target.value)} className="cm-input">
                    <option value="A">Set A</option>
                    <option value="B">Set B</option>
                    <option value="C">Set C</option>
                    <option value="D">Set D</option>
                  </select>
                </label>
                <label className="cm-field">
                  <span className="cm-label">Room</span>
                  <input value={form.room} onChange={(e) => update("room", e.target.value)} placeholder="e.g. LAB1" className="cm-input" />
                </label>
                <label className="cm-field">
                  <span className="cm-label">Day</span>
                  <select value={form.day} onChange={(e) => update("day", e.target.value)} className="cm-input">
                    {["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].map((d) => (
                      <option key={d} value={d}>{d}</option>
                    ))}
                  </select>
                </label>
                <div className="cm-field">
                  <span className="cm-label">Time</span>
                  <div className="cm-time">
                    <input value={form.startTime} onChange={(e) => update("startTime", e.target.value)} placeholder="1:00 PM" aria-label="Start time" className="cm-input" />
                    <span aria-hidden className="cm-dim">–</span>
                    <input value={form.endTime} onChange={(e) => update("endTime", e.target.value)} placeholder="4:00 PM" aria-label="End time" className="cm-input" />
                  </div>
                </div>
              </div>
            </section>

            <section className="cm-section">
              <div className="cm-section-head">
                <span className="cm-section-ico" aria-hidden><PhUsers size={17} weight="duotone" /></span>
                <h3 className="cm-section-title">Class list</h3>
                <span className="cm-chip">Optional</span>
                <button type="button" onClick={downloadCSVTemplate} className="cm-link">
                  <PhDownload size={15} weight="bold" /> Template
                </button>
              </div>
              <p className="cm-hint">Add the students from an Excel or CSV file (student number and name). They are added to this class when you create it.</p>

              {!selectedFile ? (
                <div onDragOver={handleDragOver} onDragLeave={handleDragLeave} onDrop={handleDrop} className={`cm-drop ${isDragging ? "is-over" : ""}`}>
                  <span className="cm-drop-ico" aria-hidden><PhFileXls size={26} weight="duotone" /></span>
                  <p className="cm-drop-title">Drop the class list here</p>
                  <p className="cm-drop-sub">Excel (.xlsx, .xls) or CSV</p>
                  <label className="cm-btn-ghost mt-2">
                    <PhUpload size={15} weight="bold" /> Choose file
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".xlsx,.xls,.csv"
                      className="sr-only"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) processFile(file);
                      }}
                    />
                  </label>
                </div>
              ) : (
                <div>
                  <div className="cm-file">
                    <span className="cm-file-ico" aria-hidden><PhFileXls size={22} weight="duotone" /></span>
                    <div className="min-w-0">
                      <p className="cm-file-name">{selectedFile.name}</p>
                      <p className="cm-file-meta">
                        {(selectedFile.size / 1024).toFixed(1)} KB ·{" "}
                        <span className="cm-pill-ok"><PhCheck size={12} weight="fill" /> {parsedStudents.length} student{parsedStudents.length === 1 ? "" : "s"}</span>
                      </p>
                    </div>
                    <button type="button" onClick={removeFile} disabled={saving} className="cm-remove">
                      <PhTrash size={14} weight="bold" /> Remove
                    </button>
                  </div>
                  {parsedStudents.length > 0 && (
                    <div className="cm-table">
                      <p className="cm-table-head">First {Math.min(parsedStudents.length, 5)} of {parsedStudents.length}</p>
                      {parsedStudents.slice(0, 5).map((st) => (
                        <div key={st.studentId} className="cm-row">
                          <span className="cm-mono">{st.studentId}</span>
                          <span className="truncate">{st.studentName}</span>
                          <span className="cm-dim">{st.program || st.yearLevel || form.yearLevel}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {readingFile && (
                <p className="cm-note is-info"><PhSpinner size={16} className="cm-spin shrink-0" /> Reading the file…</p>
              )}
              {fileError && (
                <p className="cm-note is-bad"><PhWarn size={16} weight="fill" className="shrink-0" /> {fileError}</p>
              )}
            </section>
          </form>
        </div>

        <div className="cm-foot">
          {parsedStudents.length > 0 ? (
            <span className="cm-foot-note is-ok"><PhCheck size={15} weight="fill" /> {parsedStudents.length} student{parsedStudents.length === 1 ? "" : "s"} will be added</span>
          ) : (
            <span className="cm-foot-note"><span className="cm-req">*</span> Required</span>
          )}
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} disabled={saving} className="cm-btn-ghost">Cancel</button>
            <button type="submit" form="create-class-form" disabled={saving || readingFile} className="cm-btn-main">
              {saving ? (
                <><PhSpinner size={16} className="cm-spin" /> {stageMessage || "Saving…"}</>
              ) : parsedStudents.length > 0 ? (
                <><PhUsers size={16} weight="bold" /> Create class and add students</>
              ) : (
                <><PhPlus size={16} weight="bold" /> Create class</>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function ImportClassesModal({ onClose, onImported }: { onClose: () => void; onImported: () => void }) {
  const { user: authUser } = useAuth();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [fileName, setFileName] = useState("");
  const [stage, setStage] = useState("");

  const handleFile = async (file: File | undefined) => {
    if (!file || loading) return;
    setError("");
    setPreview(null);
    setFileName(file.name);
    setStage("Validating file…");
    setLoading(true);
    try {
      const { rows } = await withTimeout(importClassesFromFile(file), 30_000, "File reading");
      setStage("Building preview…");
      const built = buildImportPreview(rows);
      setPreview(built);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to read file.");
    } finally {
      setLoading(false);
      setStage("");
    }
  };

  const confirm = async () => {
    if (!preview || preview.classes.length === 0 || loading) return;
    setLoading(true);
    setError("");
    const stageLabels: Record<ImportStage, string> = {
      validating: "Validating file…",
      "saving-class": "Saving subject and class…",
      "saving-students": "Saving students…",
      verifying: "Verifying saved records…",
      refreshing: "Refreshing workspace…",
    };
    try {
      const result = await withTimeout(
        confirmImportPreview(preview, authUser?.id ?? null, (s, detail) => {
          setStage(detail || stageLabels[s]);
        }),
        120_000,
        "Class import"
      );
      try {
        await logAudit(supabaseClient, {
          userId: authUser?.id ?? null,
          action: "class.import",
          description: `Imported ${result.studentsAdded} students into ${result.classesCreated + result.classesUpdated} classes.`,
        });
      } catch {
        /* audit is best-effort */
      }
      const failed = [...new Set(result.studentsFailed)];
      const elsewhere = new Set(result.studentsElsewhere ?? []);
      const otherFailed = failed.filter((sid) => !elsewhere.has(sid));
      const classCount = result.classesCreated + result.classesUpdated;
      if (failed.length > 0) {
        // Partial completion: refresh visible lists, keep the dialog open,
        // and name the exact rows. Retrying is idempotent (no duplicates).
        const list = (ids: string[]) => `${ids.slice(0, 8).join(", ")}${ids.length > 8 ? ` (+${ids.length - 8} more)` : ""}`;
        const parts = [`Imported ${result.studentsAdded} of ${preview.totalStudents} students into ${classCount} class${classCount === 1 ? "" : "es"}.`];
        if (elsewhere.size > 0) {
          parts.push(
            `${elsewhere.size === 1 ? "This student number already belongs" : `These ${elsewhere.size} student numbers already belong`} to another department, so ${elsewhere.size === 1 ? "it was" : "they were"} not added: ${list([...elsewhere])}. A student can only be in one department.`
          );
        }
        if (otherFailed.length > 0) {
          parts.push(`Could not save: ${list(otherFailed)}. Retrying is safe and will not duplicate successful rows.`);
        }
        const summary = parts.join(" ");
        setError(summary);
        toast.warning("Import partially completed.", { description: summary });
        onImported();
        return;
      }
      toast.success(`Imported ${result.studentsAdded} students into ${classCount} class${classCount === 1 ? "" : "es"}`);
      onImported();
      onClose();
    } catch (err) {
      const detail = describeAcademyError(err, "Unable to import classes.");
      setError(detail);
      toast.error("Import failed.", { description: detail });
    } finally {
      setLoading(false);
      setStage("");
    }
  };

  return (
    <div className="cm-overlay" role="dialog" aria-modal="true" aria-labelledby="cm-import-title">
      <div className="cm-sheet is-narrow">
        <div className="cm-head">
          <div className="cm-head-left">
            <span className="cm-badge" aria-hidden><PhTable size={24} weight="duotone" /></span>
            <div>
              <p className="cm-eyebrow">Import class lists</p>
              <h2 id="cm-import-title" className="cm-title">Import from Excel</h2>
              <p className="cm-sub">One file can hold many classes. Rows with the same subject, CN, year and set become one class.</p>
            </div>
          </div>
          <button type="button" onClick={onClose} disabled={loading} className="cm-x" aria-label="Close">
            <PhX size={18} weight="bold" />
          </button>
        </div>

        <div className="cm-body">
          <section className="cm-section">
            <label className="cm-drop cursor-pointer">
              <span className="cm-drop-ico" aria-hidden><PhFileXls size={26} weight="duotone" /></span>
              <p className="cm-drop-title">{fileName || "Choose a file to import"}</p>
              <p className="cm-drop-sub">Excel (.xlsx, .xls) or CSV · no instructor column needed</p>
              <span className="cm-btn-ghost mt-2"><PhUpload size={15} weight="bold" /> {fileName ? "Choose another file" : "Choose file"}</span>
              <input type="file" accept=".xlsx,.xls,.csv" className="sr-only" disabled={loading} onChange={(e) => handleFile(e.target.files?.[0])} />
            </label>
            <div className="mt-3 flex justify-center">
              <button type="button" onClick={downloadCSVTemplate} className="cm-link" style={{ marginLeft: 0 }}>
                <PhDownload size={15} weight="bold" /> Download the template
              </button>
            </div>

            {loading && (
              <p className="cm-note is-info"><PhSpinner size={16} className="cm-spin shrink-0" /> {stage || "Working…"}</p>
            )}
            {error && (
              <p className="cm-note is-bad"><PhWarn size={16} weight="fill" className="shrink-0" /> {error}</p>
            )}
          </section>

          {preview && (
            <section className="cm-section">
              <div className="cm-stats">
                <div className="cm-stat"><b>{preview.classes.length}</b><span>Classes found</span></div>
                <div className="cm-stat"><b>{preview.totalStudents}</b><span>Students found</span></div>
              </div>
              {preview.classes.length > 0 && (
                <div className="cm-table" style={{ maxHeight: 220, overflowY: "auto" }}>
                  {preview.classes.map((c) => (
                    <div key={c.key} className="cm-class">
                      <strong>{c.subjectCode}</strong>
                      <span className="truncate">{c.subjectName}</span>
                      <span className="cm-dim">{[c.cn, c.yearLevel, c.set ? `Set ${c.set}` : ""].filter(Boolean).join(" · ")} · {c.students.length} students</span>
                      <span className={`cm-tag ${c.isNew ? "is-new" : "is-old"}`}>{c.isNew ? "New" : "Existing"}</span>
                    </div>
                  ))}
                </div>
              )}
              {preview.errors.length > 0 && (
                <div className="cm-note is-bad">
                  <PhWarn size={16} weight="fill" className="mt-0.5 shrink-0" />
                  <div>
                    {preview.errors.length} row{preview.errors.length === 1 ? "" : "s"} can't be imported
                    <ul className="max-h-32 overflow-y-auto">
                      {preview.errors.slice(0, 50).map((e, i) => <li key={i}>• {e}</li>)}
                    </ul>
                  </div>
                </div>
              )}
              {preview.warnings.length > 0 && (
                <div className="cm-note is-warn">
                  <PhWarn size={16} weight="fill" className="mt-0.5 shrink-0" />
                  <div>
                    {preview.warnings.length} thing{preview.warnings.length === 1 ? "" : "s"} to check
                    <ul className="max-h-24 overflow-y-auto">
                      {preview.warnings.slice(0, 30).map((w, i) => <li key={i}>• {w}</li>)}
                    </ul>
                  </div>
                </div>
              )}
            </section>
          )}
        </div>

        <div className="cm-foot">
          <span className="cm-foot-note">{preview ? "Importing twice is safe: nothing is duplicated." : "Pick a file to see a preview first."}</span>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} disabled={loading} className="cm-btn-ghost">Cancel</button>
            <button type="button" onClick={confirm} disabled={!preview || preview.classes.length === 0 || loading} className="cm-btn-main">
              {loading && preview ? <><PhSpinner size={16} className="cm-spin" /> Importing…</> : <><PhUpload size={16} weight="bold" /> Import</>}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function AnalyticsPage() {
  const academy = useAcademyDataset();
  const threshold = readThreshold();
  const [filters, setFilters] = useState({ academicYear: "All", semester: "All", yearLevel: "All", set: "All", subject: "All", faculty: "All" });
  const setFilter = (key: keyof typeof filters) => (value: string) => setFilters((current) => ({ ...current, [key]: value }));

  // Only sessions dated today or earlier count (same rule as everywhere else).
  const pastRows = useMemo(() => academy.rows.filter((r) => r.date && r.date <= academy.today), [academy.rows, academy.today]);

  // Every dropdown lists only values that really exist in the data.
  const optionsOf = (pick: (r: (typeof pastRows)[number]) => string) =>
    Array.from(new Set(pastRows.map(pick).filter(Boolean))).sort((x, y) => x.localeCompare(y));
  const options = useMemo(
    () => ({
      academicYear: optionsOf((r) => r.academicYear),
      semester: optionsOf((r) => r.semester),
      yearLevel: optionsOf((r) => r.yearLevel),
      set: optionsOf((r) => String(r.set ?? "")),
      subject: optionsOf((r) => r.subject),
      faculty: optionsOf((r) => r.faculty || "No instructor"),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pastRows],
  );

  const filtered = useMemo(
    () =>
      pastRows.filter(
        (r) =>
          (filters.academicYear === "All" || r.academicYear === filters.academicYear) &&
          (filters.semester === "All" || r.semester === filters.semester) &&
          (filters.yearLevel === "All" || r.yearLevel === filters.yearLevel) &&
          (filters.set === "All" || String(r.set ?? "") === filters.set) &&
          (filters.subject === "All" || r.subject === filters.subject) &&
          (filters.faculty === "All" || (r.faculty || "No instructor") === filters.faculty),
      ),
    [pastRows, filters],
  );

  const tally = tallyStatuses(filtered.map((r) => r.status));
  const attendanceRate = tally.total > 0 ? attendancePercentage(tally) : null;
  const studentsAtRisk = useMemo(() => {
    const byStudent = new Map<string, string[]>();
    for (const r of filtered) byStudent.set(r.studentId, [...(byStudent.get(r.studentId) ?? []), r.status]);
    let count = 0;
    for (const statuses of byStudent.values()) {
      const t = tallyStatuses(statuses);
      if (t.total > 0 && attendancePercentage(t) < threshold) count += 1;
    }
    return { count, students: byStudent.size };
  }, [filtered, threshold]);

  const trend = useMemo(() => dailyTrend(filtered), [filtered]);
  const byYear = useMemo(() => rateByGroup(filtered, (r) => r.yearLevel), [filtered]);
  const bySet = useMemo(() => rateByGroup(filtered, (r) => (r.set ? `Set ${r.set}` : "")), [filtered]);
  const bySubject = useMemo(() => rateByGroup(filtered, (r) => r.subjectCode || r.subject).slice(0, 10), [filtered]);
  const byFaculty = useMemo(() => rateByGroup(filtered, (r) => r.faculty || "No instructor").slice(0, 10), [filtered]);
  const statusData = [
    { name: "Present", value: tally.present },
    { name: "Late", value: tally.late },
    { name: "Absent", value: tally.absent },
  ];
  const activeFilters = Object.values(filters).filter((v) => v !== "All").length;

  if (academy.isLoading) return <AcademyLoadingPanel label="analytics data" />;
  if (academy.error) return <AcademyErrorPanel error={academy.error} onRetry={academy.retry} />;

  const rateTooltip = {
    ...CHART.tooltip,
    formatter: (value: number, _name: string, item: { payload?: { marks?: number } }) => [`${value}% (${item?.payload?.marks ?? 0} marks)`, "Attendance"],
  };
  const RateBars = ({ data }: { data: Array<{ name: string; rate: number; marks: number }> }) =>
    data.length === 0 ? (
      <p className="grid h-full place-items-center text-xs text-[#a19c94]">No attendance in this selection.</p>
    ) : (
      <ResponsiveContainer width="100%" height={220}>
        <BarChart data={data} margin={{ top: 10, right: 12, left: -8, bottom: 0 }}>
          <CartesianGrid {...CHART.grid} />
          <XAxis dataKey="name" tick={CHART.axisTick} tickLine={false} axisLine={false} interval={0} />
          <YAxis domain={[0, 100]} unit="%" tick={CHART.axisTick} tickLine={false} axisLine={false} />
          <Tooltip {...rateTooltip} />
          <Bar dataKey="rate" radius={[8, 8, 3, 3]} maxBarSize={48}>
            {data.map((entry) => (
              <Cell key={entry.name} fill={entry.rate >= threshold ? STATUS.present : entry.rate >= 60 ? STATUS.late : STATUS.absent} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    );

  const filterDefs: Array<{ key: keyof typeof filters; label: string; all: string }> = [
    { key: "academicYear", label: "School year", all: "Every school year" },
    { key: "semester", label: "Semester", all: "Every semester" },
    { key: "yearLevel", label: "Year level", all: "Every year level" },
    { key: "set", label: "Set", all: "Every set" },
    { key: "subject", label: "Subject", all: "Every subject" },
    { key: "faculty", label: "Instructor", all: "Every instructor" },
  ];

  return (
    <main className="p-5 sm:p-8">
      <Header title="Analytics" description="Attendance up to today. Every chart uses the same rule: present and late count as attended, absent does not." badge="Live data" />
      <div className="mt-6 flex flex-wrap items-center gap-2">
        {filterDefs.map((f) =>
          options[f.key].length > 0 ? (
            <select
              key={f.key}
              aria-label={f.label}
              value={filters[f.key]}
              onChange={(event) => setFilter(f.key)(event.target.value)}
              className="h-10 rounded-xl border border-[#e4e0d9] bg-white px-3 text-xs font-semibold text-[#1b1f3b] outline-none"
            >
              <option value="All">{f.all}</option>
              {options[f.key].map((option) => (
                <option key={option} value={option}>{f.key === "set" ? `Set ${option}` : option}</option>
              ))}
            </select>
          ) : null,
        )}
        {activeFilters > 0 && (
          <button onClick={() => setFilters({ academicYear: "All", semester: "All", yearLevel: "All", set: "All", subject: "All", faculty: "All" })} className="h-10 px-2 text-xs font-bold text-[#3f51c5]">
            Clear filters
          </button>
        )}
      </div>

      <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard label="Attendance rate" value={attendanceRate === null ? "–" : `${attendanceRate}%`} detail={`From ${tally.total} student marks`} icon={BarChart3} color="#3f51c5" />
        <StatCard label="Present" value={String(tally.present)} detail="Marked on time" icon={CalendarCheck} color="#22c55e" />
        <StatCard label="Late" value={String(tally.late)} detail="Came in late (still counts as attended)" icon={Activity} color="#f59e0b" />
        <StatCard label="Absent" value={String(tally.absent)} detail="Marked absent" icon={X} color="#ef4444" />
        <StatCard label="Students below target" value={String(studentsAtRisk.count)} detail={`Under ${threshold}%, out of ${studentsAtRisk.students} students`} icon={AlertTriangle} color="#e11d48" />
      </div>

      <div className="mt-6 grid gap-5 lg:grid-cols-2">
        <AnalyticsChart title="Attendance rate by day">
          {trend.length === 0 ? (
            <p className="grid h-full place-items-center text-xs text-[#a19c94]">No attendance in this selection.</p>
          ) : (
            <ResponsiveContainer width="100%" height={220}>
              <LineChart data={trend} margin={{ top: 10, right: 12, left: -8, bottom: 0 }}>
                <CartesianGrid {...CHART.grid} />
                <XAxis dataKey="date" tick={CHART.axisTick} tickLine={false} axisLine={false} tickFormatter={(d: string) => d.slice(5)} />
                <YAxis domain={[0, 100]} unit="%" tick={CHART.axisTick} tickLine={false} axisLine={false} />
                <Tooltip {...CHART.tooltip} formatter={(value: number, name: string) => [name === "rate" ? `${value}%` : value, name === "rate" ? "Attendance" : name]} />
                <Line type="monotone" dataKey="rate" stroke="#3f51c5" strokeWidth={3} dot={{ r: 3.5, fill: "#fff", strokeWidth: 2.5 }} activeDot={{ r: 6 }} />
              </LineChart>
            </ResponsiveContainer>
          )}
        </AnalyticsChart>

        <AnalyticsChart title="Present, late and absent marks">
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={statusData} margin={{ top: 10, right: 12, left: -8, bottom: 0 }}>
              <CartesianGrid {...CHART.grid} />
              <XAxis dataKey="name" tick={CHART.axisTick} tickLine={false} axisLine={false} />
              <YAxis allowDecimals={false} tick={CHART.axisTick} tickLine={false} axisLine={false} />
              <Tooltip {...CHART.tooltip} formatter={(value: number) => [value, "Marks"]} />
              <Bar dataKey="value" radius={[10, 10, 4, 4]} maxBarSize={72}>
                {statusData.map((entry) => (
                  <Cell key={entry.name} fill={({ Present: STATUS.present, Late: STATUS.late, Absent: STATUS.absent } as Record<string, string>)[entry.name]} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </AnalyticsChart>

        <AnalyticsChart title="Attendance rate by year level"><RateBars data={byYear} /></AnalyticsChart>
        <AnalyticsChart title="Attendance rate by set"><RateBars data={bySet} /></AnalyticsChart>
        <AnalyticsChart title="Attendance rate by subject"><RateBars data={bySubject} /></AnalyticsChart>
        <AnalyticsChart title="Attendance rate by instructor"><RateBars data={byFaculty} /></AnalyticsChart>
      </div>
      <p className="mt-4 text-[11px] text-[#8c877f]">
        Bar colours: green at or above your {threshold}% target, amber from 60%, red below 60%. Change the target in Settings.
      </p>
    </main>
  );
}

function RiskPage() {
  const academy = useAcademyDataset();
  const records = useMemo(() => academy.studentRecords(readThreshold()), [academy]);
  if (academy.isLoading) return <AcademyLoadingPanel label="risk data" />;
  if (academy.error || !academy.snapshot) return <AcademyErrorPanel error={academy.error as AcademyError} onRetry={academy.retry} />;
  return (
    <main className="p-5 sm:p-8">
      <GlyphHeader glyph={GlyphFlag} accent="#e0675f" title="Attendance Risk">Students at or near the absence limit in a subject, so you can act before it becomes a drop.</GlyphHeader>
      <AbsenceWatch snapshot={academy.snapshot} records={records} today={academy.today} />
    </main>
  );
}

function ReportsPage() {
  const academy = useAcademyDataset();
  const { profile } = useAuth();
  const deptId = useActiveDepartmentId();
  const deptName = useDepartmentName(deptId);
  if (academy.isLoading) return <AcademyLoadingPanel label="report data" />;
  if (academy.error || !academy.snapshot) return <AcademyErrorPanel error={academy.error as AcademyError} onRetry={academy.retry} />;
  return (
    <main className="p-5 sm:p-8">
      <GlyphHeader glyph={GlyphSheet} accent="#8ea2ff" title="Reports">Make the attendance sheet of one class, one instructor or the whole department for Prelim, Midterm, Finals or any dates. Download it as PDF or Excel, or print it to sign.</GlyphHeader>
      <ReportCenter snapshot={academy.snapshot} today={academy.today} departmentName={deptName || (deptId ? "" : "All departments")} adminName={(profile?.full_name || "").trim()} />
    </main>
  );
}

function ResearchPage() {
  const people = usePeople();
  const { user: researchUser } = useAuth();
  const isTopAdmin = isTopAdminUser(researchUser);
  const roleOf = useCallback((id: string) => (people.data ?? []).find((p) => p.id === id)?.role ?? "other", [people.data]);
  const questions = useQuery({ queryKey: ["evaluation", "questions"], queryFn: () => fetchEvaluationQuestions(), staleTime: 300_000 });
  const answers = useQuery({ queryKey: ["evaluation", "answers"], queryFn: () => fetchEvaluationAnswers(), staleTime: 30_000 });
  const summary = useMemo(
    () => summarizeEvaluation(questions.data ?? [], answers.data ?? [], roleOf),
    [questions.data, answers.data, roleOf],
  );

  if (questions.isLoading || answers.isLoading) return <AcademyLoadingPanel label="evaluation results" />;
  const loadError = questions.error ?? answers.error;
  if (loadError) {
    return (
      <AcademyErrorPanel
        error={new AcademyError("unknown", loadError instanceof Error ? loadError.message : "Couldn't load the evaluation.")}
        onRetry={() => { void questions.refetch(); void answers.refetch(); }}
      />
    );
  }

  const overall = summary.overall;
  const exportCsv = () =>
    downloadCsv(
      `system-evaluation-${todayKey()}.csv`,
      toCsv(
        ["Criterion", "Statement", "Respondents", "Weighted mean", "SD", "Interpretation", "5", "4", "3", "2", "1"],
        summary.criteria.map((c) => [c.criterion, c.statement, c.n, c.mean.toFixed(2), c.sd.toFixed(2), c.n ? interpretEvaluation(c.mean).label : "", c.counts[5], c.counts[4], c.counts[3], c.counts[2], c.counts[1]]),
      ),
    );

  return (
    <main className="p-5 sm:p-8">
      <Header
        title="Research evaluation"
        description="Instructors and department heads rate the system on six criteria (1 = strongly disagree, 5 = strongly agree). Each person's answers are stored once and can be updated."
      />

      <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Overall weighted mean" value={overall === null ? "–" : overall.toFixed(2)} detail={overall === null ? "No answers yet" : `${interpretEvaluation(overall).label} (${interpretEvaluation(overall).verbal.toLowerCase()})`} icon={BarChart3} color="#3f51c5" />
        <StatCard label="Respondents" value={String(summary.respondents)} detail="People who answered" icon={Users} color="#18a875" />
        <StatCard label="Instructors" value={String(summary.byRole.instructor ?? 0)} detail="Faculty respondents" icon={UserRound} color="#0e7c86" />
        <StatCard label="Admins" value={String(summary.byRole.admin ?? 0)} detail="Administrative respondents" icon={ShieldCheck} color="#7a4a9e" />
      </div>

      <div className="mt-6 grid gap-5 xl:grid-cols-[1.15fr_0.85fr]">
        <section className="rounded-2xl border border-[#ebe7e1] bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-display text-sm font-bold">Results by criterion</h2>
            <button onClick={exportCsv} disabled={summary.respondents === 0} className="inline-flex h-9 items-center gap-1.5 rounded-[10px] px-3 text-xs font-bold text-[#3f51c5] hover:bg-[#eef0fc] disabled:opacity-40">
              <Download size={14} /> Download CSV
            </button>
          </div>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[520px] text-left text-xs">
              <thead>
                <tr className="border-b border-[#f0ece7] text-[#8c877f]">
                  <th className="py-2.5 pr-3 font-semibold normal-case tracking-normal">Criterion</th>
                  <th className="py-2.5 pr-3 text-right font-semibold normal-case tracking-normal">N</th>
                  <th className="py-2.5 pr-3 text-right font-semibold normal-case tracking-normal">Weighted mean</th>
                  <th className="py-2.5 pr-3 text-right font-semibold normal-case tracking-normal">SD</th>
                  <th className="py-2.5 font-semibold normal-case tracking-normal">Interpretation</th>
                </tr>
              </thead>
              <tbody>
                {summary.criteria.map((c) => (
                  <tr key={c.questionId} className="border-b border-[#f5f1ec] align-top last:border-0">
                    <td className="py-3 pr-3"><strong className="block text-[#1b1f3b]">{c.criterion}</strong><span className="text-[11px] text-[#8c877f]">{c.statement}</span></td>
                    <td className="py-3 pr-3 text-right tabular-nums">{c.n}</td>
                    <td className="py-3 pr-3 text-right font-bold tabular-nums">{c.n ? c.mean.toFixed(2) : "–"}</td>
                    <td className="py-3 pr-3 text-right tabular-nums text-[#77736d]">{c.n > 1 ? c.sd.toFixed(2) : "–"}</td>
                    <td className="py-3">{c.n ? interpretEvaluation(c.mean).label : <span className="text-[#a19c94]">No answers</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-4 text-[11px] leading-5 text-[#8c877f]">
            Scale: 4.21–5.00 very high, 3.41–4.20 high, 2.61–3.40 moderate, 1.81–2.60 low, 1.00–1.80 very low. Weighted mean = sum of (rating × responses) ÷ responses.
          </p>
        </section>

        {isTopAdmin ? (
          <section className="rounded-2xl border border-[#ebe7e1] bg-white p-5">
            <h2 className="font-display text-sm font-bold">Who answers</h2>
            <p className="mt-2 text-xs leading-5 text-[#77736d]">
              Instructors and department heads answer the evaluation. As the top admin you only view the results here.
            </p>
          </section>
        ) : (
          <section className="rounded-2xl border border-[#ebe7e1] bg-white p-5">
            <h2 className="font-display text-sm font-bold">Your evaluation</h2>
            <div className="mt-2"><EvaluationForm /></div>
          </section>
        )}
      </div>
    </main>
  );
}

const AUDIT_LIMIT = 300;

function AuditPage() {
  const audit = useAuditEntries(AUDIT_LIMIT);
  const { user: auditUser } = useAuth();
  const people = usePeople();
  const peopleById = useMemo(() => new Map((people.data ?? []).map((p) => [p.id, p])), [people.data]);
  if (audit.isLoading) return <AcademyLoadingPanel label="audit log" />;
  if (audit.error) return <AcademyErrorPanel error={audit.error} onRetry={() => { void audit.retry(); }} />;
  const archive = async (days: number) => {
    const { data, error } = await supabaseClient.rpc("purge_audit_logs", { p_days: days });
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success(`${Number(data) || 0} old entries archived.`);
    void audit.retry();
  };
  return <AuditLog entries={audit.entries ?? []} peopleById={peopleById} limit={AUDIT_LIMIT} onArchive={isTopAdminUser(auditUser) ? archive : undefined} />;
}

type AdminProfile = {
  name: string;
  role: string;
  department: string;
  email: string;
  membershipNumber: string;
  facultyCode: string;
  classCode: string;
  subjectLoad: string;
  school: string;
  bio: string;
  photo: string;
  coverPhoto: string;
};

const adminProfileKey = "rmmc-admin-profile";
const adminProfileUpdatedEvent = "rmmc-admin-profile-updated";
const defaultAdminProfile: AdminProfile = {
  name: "",
  role: "Administrator",
  // Left empty on purpose: the page shows the real department (or "All departments").
  department: "",
  email: "",
  membershipNumber: "",
  facultyCode: "",
  classCode: "",
  subjectLoad: "",
  school: "Ramon Magsaysay Memorial Colleges Inc.",
  bio: "",
  photo: "",
  coverPhoto: "",
};

function readAdminProfile(): AdminProfile {
  try {
    const stored = JSON.parse(localStorage.getItem(adminProfileKey) || "null") as Partial<AdminProfile> | null;
    return { ...defaultAdminProfile, ...(stored || {}) };
  } catch {
    return defaultAdminProfile;
  }
}

function AdminProfilePage() {
  return <MyProfile legacyKey={adminProfileKey} legacyEvent={adminProfileUpdatedEvent} />;
}

function SettingsPage() {
  return <SettingsCenter role="admin" legacyKey={adminProfileKey} legacyEvent={adminProfileUpdatedEvent} sidebarKey={adminSidebarCollapsedKey} />;
}

function AnalyticsChart({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-[#ebe7e1] bg-white p-5 shadow-[0_8px_20px_rgba(15,23,42,0.04)]">
      <h2 className="font-display text-sm font-bold">{title}</h2>
      <div className="mt-3 h-[220px]">{children}</div>
    </section>
  );
}

function FilterSelect({ label, value, onChange, options }: { label: string; value: string; onChange: (value: string) => void; options: readonly string[] }) {
  return (
    <label className="block text-[10px] font-bold uppercase tracking-[0.14em] text-[#7b7a75]">
      <span className="mb-1.5 block">{label}</span>
      <select value={value} onChange={(event) => onChange(event.target.value)} className="w-full rounded-lg border border-[#ebe7e1] bg-white px-3 py-2 text-xs font-medium text-[#1f2430] outline-none focus:border-[#3f51c5]">
        {options.map((option) => (
          <option key={option} value={option}>{option}</option>
        ))}
      </select>
    </label>
  );
}

function InfoBlock({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-[#ebe7e1] bg-[#faf9f7] p-4">
      <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#8c877f]">{label}</p>
      <strong className="mt-2 block text-sm">{value}</strong>
    </div>
  );
}

function StatMini({ label, value, color }: { label: string; value: string; color: string }) {
  return (
    <div className="rounded-xl border border-[#ebe7e1] bg-[#faf9f7] p-4">
      <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#8c877f]">{label}</p>
      <strong className="mt-2 block text-xl" style={{ color }}>{value}</strong>
    </div>
  );
}

function ClockIcon(props: React.ComponentProps<typeof CalendarCheck>) {
  return <CalendarCheck {...props} />;
}

export default function AdminDashboard() {
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  // Slim menu and appearance apply at once when changed in Settings.
  const [sidebarCollapsed, setSidebarCollapsed] = usePref<boolean>(adminSidebarCollapsedKey, true, (v) => v !== false);
  const { profile: rootAuthProfile, user: rootAuthUser } = useAuth();
  const theme = useWorkspaceTheme(rootAuthUser?.id);
  const rootIsTopAdmin = isTopAdminUser(rootAuthUser);
  const rootDepartmentId = adminDepartmentId(rootAuthUser);
  // Lock a department admin to their own department, then load the list that
  // feeds the switcher and the Departments page.
  const rootActiveDept = useActiveDepartmentId();
  const rootHomeDept = homeDepartmentId(rootAuthUser);
  const rootCanEdit = canEditDepartment(rootAuthUser, rootActiveDept);
  useEffect(() => {
    setHomeDepartment(rootIsTopAdmin ? rootHomeDept : null);
  }, [rootIsTopAdmin, rootHomeDept]);
  useEffect(() => {
    if (!rootAuthUser) return;
    setLockedDepartment(rootDepartmentId);
    void fetchDepartments().catch(() => undefined);
  }, [rootAuthUser?.id, rootDepartmentId]);
  // Keep the local display profile honest: overwrite any legacy invented
  // identity with the genuine authenticated account exactly once it loads.
  useEffect(() => {
    const changed = syncLocalIdentityFromAuth("admin", {
      name: rootAuthProfile?.full_name,
      email: rootAuthProfile?.email || rootAuthUser?.email,
      photo: rootAuthProfile?.avatar_url,
    });
    if (changed) window.dispatchEvent(new Event(adminProfileUpdatedEvent));
  }, [rootAuthProfile?.full_name, rootAuthProfile?.email, rootAuthUser?.email, rootAuthProfile?.avatar_url]);
  // Floating Inbox overlay state — the existing envelope icon sets
  // isInboxOpen = true; the page underneath stays mounted and unchanged.
  const [isInboxOpen, setIsInboxOpen] = useState(false);
  const [inboxMessageId, setInboxMessageId] = useState<string | null>(null);

  const openInbox = (messageId?: string | null) => {
    setInboxMessageId(messageId ?? null);
    setIsInboxOpen(true);
  };

  const closeInbox = () => {
    setIsInboxOpen(false);
    setInboxMessageId(null);
  };

  const content = useMemo(() => {
    const pathname = location.pathname;
    if (pathname === "/dashboard" || pathname === "/admin") return rootIsTopAdmin && !rootActiveDept ? <CampusOverviewRoute /> : <DashboardHome />;
    if (pathname === "/monitoring" || pathname === "/attendance-monitoring") return <MonitoringPage />;
    if (pathname === "/calendar" || pathname === "/records" || pathname === "/attendance" || pathname === "/early-warning") return <CalendarPage />;
    if (pathname === "/students") return <StudentsPage />;
    if (pathname === "/courses") return <SubjectPage />;
    if (pathname === "/analytics") return <AnalyticsPage />;
    if (pathname === "/risk") return <RiskPage />;
    if (pathname === "/reports") return <ReportsPage />;
    if (pathname === "/research") return <ResearchPage />;
    if (pathname === "/audit") return <AuditPage />;
    if (pathname === "/departments") return rootIsTopAdmin ? <DepartmentsPage /> : <DashboardHome />;
    if (pathname === "/people") return <PeoplePage />;
    if (pathname === "/admin/profile") return <AdminProfilePage />;
    if (pathname === "/settings") return <SettingsPage />;
    return <DashboardHome />;
  }, [location.pathname, rootIsTopAdmin, rootActiveDept]);
  const viewOnlyPaths = ["/dashboard", "/admin", "/monitoring", "/attendance-monitoring", "/records", "/attendance", "/calendar", "/students", "/courses", "/analytics", "/risk", "/early-warning", "/reports"];
  const showViewOnly =
    rootIsTopAdmin && !rootCanEdit && viewOnlyPaths.includes(location.pathname) &&
    !((location.pathname === "/dashboard" || location.pathname === "/admin") && !rootActiveDept);

  return (
    <div className={`pro-skin flex min-h-screen bg-[#faf8f4] text-[#1f2430]${theme.dark ? " app-dark" : ""}`}>
      <Sidebar open={menuOpen} close={() => setMenuOpen(false)} collapsed={sidebarCollapsed} toggleCollapse={() => setSidebarCollapsed(!sidebarCollapsed)} />
      <div className="min-w-0 flex-1">
        <Topbar openMenu={() => setMenuOpen(true)} onInboxOpen={openInbox} inboxOpen={isInboxOpen} />
        <div className="min-h-[calc(100vh-76px)]">{showViewOnly && <ViewOnlyBanner activeId={rootActiveDept} homeId={rootHomeDept} />}<ErrorBoundary>{content}</ErrorBoundary></div>
      </div>
      {isInboxOpen && (
        <FloatingInbox
          user={getAdminUser()}
          initialMessageId={inboxMessageId}
          onClose={closeInbox}
        />
      )}
    </div>
  );
}
