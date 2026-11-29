import { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CalendarCheck,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock3,
  FileCheck2,
  History,
  KeyRound,
  LockKeyhole,
  Menu,
  Moon,
  PanelLeftClose,
  Palette,
  Pencil,
  QrCode,
  Search,
  ShieldCheck,
  Smartphone,
  Sun,
  UserRound,
  Users,
  X,
  Bell,
  BellRing,
  ClipboardCheck,
  Mail,
  Send,
  Trash2,
  Settings,
} from "@/components/icons";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { findFacultyCode, type FacultyCodeRecord } from "@/lib/faculty-code";
import {
  classOfferingsUpdatedEvent,
  connectInstructorWithAssignmentCode,
  syncClassOfferingsCache,
  type ClassOffering,
  type ClassStudent,
} from "@/lib/class-offerings";
import {
  deleteMessageForUser,
  formatRelativeTime,
  getAdminUser,
  getCurrentInstructorUser,
  getDirectoryUsers,
  getInbox,
  getNotifications,
  getSent,
  getUnreadMessageCount,
  getUnreadNotificationCount,
  markAllNotificationsRead,
  markMessageRead,
  markNotificationRead,
  messagesUpdatedEvent,
  notificationsUpdatedEvent,
  notifyUser,
  sendMessage,
  getMessageIdFromSearch,
  resolveUserName,
  setRealDirectoryCache,
  syncLocalIdentityFromAuth,
  type DirectoryUser,
} from "@/lib/communications";
import { useAuth } from "@/lib/auth";
import FloatingInbox from "@/components/FloatingInbox";
import { TodayReminder } from "@/components/TodayReminder";
import SubjectLoads from "@/pages/instructor/SubjectLoads";
import EvaluationForm, { useEvaluationDone } from "@/components/evaluation/EvaluationForm";
import MyProfile from "@/components/profile/MyProfile";
import BrandLoader from "@/components/BrandLoader";
import { GlyphAllIn, GlyphChart, GlyphClipboard, GlyphEraser, GlyphFind, GlyphFlag, GlyphNoClass, GlyphSave, GlyphSheet, GlyphSwap } from "@/components/glyphs";
import CommsCenter from "@/components/CommsCenter";
import SettingsCenter from "@/components/settings/SettingsCenter";
import ClassHeader from "@/pages/instructor/ClassHeader";
import { liveRate } from "@/lib/attendance-report";
import { formatClock, scheduleLine, timeRange } from "@/lib/time-format";
import { takePendingClass } from "@/lib/pending-class";
import { revealThemeChange, usePref, useWorkspaceTheme } from "@/lib/preferences";
import { weekdaysOf } from "@/lib/class-calendar";
import "@/styles/pro-skin.css";
import "@/styles/dark-skin.css";
import HeroScene from "@/components/HeroScene";
import CampusBuddy from "@/components/buddy/CampusBuddy";
import { LiveClockChip } from "@/components/buddy/LiveClock";
import { greetingFor, useDayPart } from "@/lib/daypart";
import type { BuddyFacts } from "@/components/buddy/lines";
import { LineReveal, Reveal } from "@/components/motion";
import PeoplePage from "@/components/profile/PeoplePage";
import { findPendingToday, timeToMinutes, weekdayIndex } from "@/lib/earlyWarning";
import { useDepartmentName } from "@/lib/departments";
import { useRemoteBellLayer } from "@/lib/useBellNotifications";
import { useRemoteInboxLayer } from "@/lib/useInboxRemote";
import { mergeNotificationLists } from "@/lib/notifications-remote";
import {
  sessionsForScope,
  submitSessions,
  type ReportScope,
} from "@/lib/attendance-reports";
import { refreshAcademyData, registerAcademyRefresher } from "@/lib/class-offerings";
import {
  AcademyError,
  cancelSession,
  enrichClass,
  fetchDayAttendance,
  findSession,
  logAudit,
  needsZeroPresentConfirm,
  normalizeStatus,
  reportSession,
  saveSessionAttendance,
  toAcademyError,
  todayKey,
  useInstructorAcademy,
  withTimeout,
  type AcademySnapshot,
  type AttendanceStatus,
  type DbRecord,
  type DbSession,
  type DbStudent,
  type DbSubject,
  type DirectoryEntry,
} from "@/lib/academic";
import { supabase } from "@/lib/supabase";
import { deliverOrFallback, notifyRemoteAdmins, type RpcClient } from "@/lib/notify-remote";

/** Active marking statuses. Legacy Excused rows are read-only history. */
type Status = "Present" | "Late" | "Absent";
type Student = { id: string; name: string; studentId: string; uuid?: string };
type ClassItem = {
  id: string;
  code: string;
  title: string;
  schedule: string;
  section: string;
  room: string;
  day: string;
  instructor: string;
  students: Student[];
  status: "Not started" | "In progress" | "Submitted";
};
type Session = {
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
type AttendanceRecord = {
  id: number;
  student: string;
  studentId: string;
  course: string;
  section: string;
  date: string;
  time: string;
  status: Status;
  recordedBy: string;
  verification: string;
};


const instructorProfileKey = "rmmc-instructor-profile";
const instructorProfileUpdatedEvent = "rmmc-instructor-profile-updated";
const instructorSidebarCollapsedKey = "rmmc-instructor-sidebar-collapsed";

type InstructorProfile = {
  name: string;
  role: string;
  department: string;
  email: string;
  membershipNumber: string;
  facultyCode: string;
  classCode: string;
  subjectLoad: string;
  connectedFacultyName: string;
  connectedMembershipNumber: string;
  connectedDepartment: string;
  connectedSchool: string;
  connectedClassCode: string;
  connectedSubjectLoad: string;
  bio: string;
  photo: string;
  coverPhoto: string;
};
const defaultInstructorProfile: InstructorProfile = {
  name: "",
  role: "Instructor",
  department: "",
  email: "",
  membershipNumber: "",
  facultyCode: "",
  classCode: "",
  subjectLoad: "",
  connectedFacultyName: "",
  connectedMembershipNumber: "",
  connectedDepartment: "",
  connectedSchool: "",
  connectedClassCode: "",
  connectedSubjectLoad: "",
  bio: "",
  photo: "",
  coverPhoto: "",
};
const fakeInstructorNames = new Set([
  "Jane Oro Alfares",
  "Karen Felanca",
  "Noel Cayunda",
  "Justine John DeAla",
  "Lester Recha Ladera",
  // Legacy invented defaults from before real profiles existed.
  "King Jay Sibag",
]);
function readInstructorProfile(): InstructorProfile {
  try {
    const stored = JSON.parse(
      localStorage.getItem(instructorProfileKey) || "null",
    ) as Partial<InstructorProfile> | null;
    if (!stored || fakeInstructorNames.has(stored.name || ""))
      return { ...defaultInstructorProfile, photo: stored?.photo || "" };
    const profile = { ...defaultInstructorProfile, ...stored };
    if (
      profile.coverPhoto.includes("4222cef793a44f9a88d8e4e83859d39e") ||
      profile.coverPhoto.includes("e22d7e14c0124599888043b30eee55e0")
    )
      profile.coverPhoto = defaultInstructorProfile.coverPhoto;
    return profile;
  } catch {
    return defaultInstructorProfile;
  }
}

function InstructorSidebar({
  open,
  close,
  collapsed,
  toggleCollapse,
}: {
  open: boolean;
  close: () => void;
  collapsed: boolean;
  toggleCollapse: () => void;
}) {
  const location = useLocation();
  const [hoverExpanded, setHoverExpanded] = useState(false);
  const collapseTimer = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (collapseTimer.current !== null)
        window.clearTimeout(collapseTimer.current);
    },
    [],
  );
  const handleSidebarEnter = () => {
    if (collapseTimer.current !== null) {
      window.clearTimeout(collapseTimer.current);
      collapseTimer.current = null;
    }
    setHoverExpanded(true);
  };
  const handleSidebarLeave = () => {
    if (collapseTimer.current !== null)
      window.clearTimeout(collapseTimer.current);
    collapseTimer.current = window.setTimeout(
      () => setHoverExpanded(false),
      220,
    );
  };
  const effectiveCollapsed = collapsed && !hoverExpanded;
  const evaluationDone = useEvaluationDone();
  const allLinks = [
    {
      label: "Take Attendance",
      path: "/instructor/attendance",
      icon: CalendarCheck,
    },
    { label: "Subject Loads", path: "/instructor/loads", icon: BookOpen },
    { label: "Attendance History", path: "/instructor/history", icon: History },
    { label: "People", path: "/instructor/people", icon: Users },
    { label: "Evaluate the System", path: "/instructor/evaluation", icon: ClipboardCheck },
    { label: "Settings", path: "/instructor/settings", icon: Settings },
  ];
  // The evaluation link disappears once the instructor has submitted it.
  const links = allLinks.filter((l) => !(l.path === "/instructor/evaluation" && evaluationDone === true && location.pathname !== l.path));
  const activeIndex = Math.max(
    0,
    links.findIndex((item) => item.path === location.pathname),
  );
  return (
    <>
      <div
        className={`fixed inset-0 z-30 bg-black/50 transition md:hidden ${open ? "opacity-100" : "pointer-events-none opacity-0"}`}
        onClick={close}
      />
      <aside
        onMouseEnter={handleSidebarEnter}
        onMouseLeave={handleSidebarLeave}
        className={`fixed inset-y-0 left-0 z-40 flex w-[240px] flex-col bg-[#20201b] sidebar-collapsed-${effectiveCollapsed ? "true" : "false"} md:transition-[width] md:duration-300 ${effectiveCollapsed ? "md:w-[72px]" : "md:w-[240px]"} text-white transition-transform duration-300 md:sticky md:top-0 md:h-screen md:shrink-0 md:translate-x-0 ${open ? "translate-x-0" : "-translate-x-full"}`}
      >
        <div
          className={`flex h-[76px] items-center gap-3 border-b border-white/10 px-5 ${effectiveCollapsed ? "md:justify-center md:px-2" : ""}`}
        >
          <img
            src="https://cdn.builder.io/api/v1/image/assets%2Fc31cf18df1f543eebfa0d17130f8be9b%2F2c2392d1e5eb4e87828a2c1080871f85?format=webp&width=800&height=1200"
            alt="Ramon Magsaysay Memorial Colleges seal"
            className="h-9 w-9 rounded-full object-cover"
          />
          <div className={effectiveCollapsed ? "md:hidden" : ""}>
            <strong className="font-display block text-[11px] leading-tight">
              Ramon Magsaysay
            </strong>
            <span className="text-[9px] uppercase tracking-widest text-white/50">
              Memorial Colleges - MI
            </span>
          </div>
          <button onClick={close} className="ml-auto md:hidden">
            <X size={18} />
          </button>
        </div>
        <button
          onClick={toggleCollapse}
          className="absolute right-[-11px] top-1/2 z-10 hidden h-6 w-6 -translate-y-1/2 place-items-center rounded-full border border-[#3a3b36] bg-[#20201b] text-white shadow-lg transition hover:scale-110 md:grid"
          aria-label={
            effectiveCollapsed ? "Expand sidebar" : "Collapse sidebar"
          }
        >
          <PanelLeftClose
            size={13}
            className={effectiveCollapsed ? "rotate-180" : ""}
          />
        </button>
        <nav className="sidebar-nav relative min-h-0 flex-1 space-y-1 overflow-y-auto px-3 py-5">
          <span
            aria-hidden="true"
            className="sidebar-active-indicator"
            style={{ transform: `translateY(${activeIndex * 40}px)` }}
          />
          {links.map(({ label, path, icon: Icon }) => (
            <Link
              key={path}
              to={path}
              onClick={close}
              className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-xs font-medium transition ${effectiveCollapsed ? "md:justify-center md:px-2" : ""} ${location.pathname === path ? "bg-[#3f51c5] text-white" : "text-white/55 hover:bg-white/10 hover:text-white"}`}
            >
              <Icon size={15} />
              {!effectiveCollapsed && label}
            </Link>
          ))}
        </nav>
        <div className="border-t border-white/10 p-3">
          <button
            onClick={toggleCollapse}
            className="flex w-full items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-white/55 transition hover:bg-white/10 hover:text-white"
            aria-label={
              effectiveCollapsed ? "Expand sidebar" : "Collapse sidebar"
            }
          >
            <PanelLeftClose
              size={15}
              className={effectiveCollapsed ? "rotate-180" : ""}
            />
            {!effectiveCollapsed && "Collapse sidebar"}
          </button>
        </div>
      </aside>
    </>
  );
}
function LogoutDialog({
  close,
  confirm,
}: {
  close: () => void;
  confirm: () => void;
}) {
  return (
    <div className="fixed inset-0 z-[80] grid place-items-center bg-[#111216]/60 p-5">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="instructor-logout-title"
        className="animate-modal w-full max-w-sm rounded-2xl border border-[#ebe7e1] bg-white p-6 shadow-2xl"
      >
        <h2
          id="instructor-logout-title"
          className="font-display text-lg font-bold"
        >
          Log out?
        </h2>
        <p className="mt-2 text-sm text-[#77736d]">
          Are you sure you want to log out of the RMMC-MI workspace?
        </p>
        <div className="mt-6 flex justify-end gap-2">
          <button
            onClick={close}
            className="rounded-lg border border-[#e5ded5] px-4 py-2.5 text-xs font-bold text-[#77736d] transition hover:bg-[#f7f3ed]"
          >
            Cancel
          </button>
          <button
            onClick={confirm}
            className="rounded-lg bg-rose-600 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-rose-700"
          >
            Confirm logout
          </button>
        </div>
      </div>
    </div>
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
function InstructorTopbar({
  openMenu,
  query,
  setQuery,
  darkMode,
  setDarkMode,
  hideMenuButton,
  onInboxOpen,
  inboxOpen = false,
}: {
  inboxOpen?: boolean;
  openMenu: () => void;
  query: string;
  setQuery: (value: string) => void;
  darkMode: boolean;
  setDarkMode: (value: boolean) => void;
  hideMenuButton?: boolean;
  onInboxOpen: (messageId?: string | null) => void;
}) {
  const navigate = useNavigate();
  const { signOut, profile: authAccount, user: authUser } = useAuth();
  const topbarPhoto = (authAccount?.avatar_url || "").trim();
  const [profile, setProfile] = useState<InstructorProfile>(
    readInstructorProfile,
  );
  const [profileOpen, setProfileOpen] = useState(false);
  const topbarName = (authAccount?.full_name || profile.name || "Instructor").trim();
  const topbarEmail = authAccount?.email || "";
  const topbarInitials = topbarName.split(" ").map((part) => part[0]).join("").slice(0, 2).toUpperCase();
  useEffect(() => {
    const syncProfile = () => {
      setProfile(readInstructorProfile());
      refreshInstructorComms();
    };
    refreshInstructorComms();
    window.addEventListener(instructorProfileUpdatedEvent, syncProfile);
    window.addEventListener(notificationsUpdatedEvent, refreshInstructorComms);
    window.addEventListener(messagesUpdatedEvent, refreshInstructorComms);
    window.addEventListener("storage", refreshInstructorComms);
    return () => {
      window.removeEventListener(instructorProfileUpdatedEvent, syncProfile);
      window.removeEventListener(
        notificationsUpdatedEvent,
        refreshInstructorComms,
      );
      window.removeEventListener(messagesUpdatedEvent, refreshInstructorComms);
      window.removeEventListener("storage", refreshInstructorComms);
    };
  }, []);
  const [logoutOpen, setLogoutOpen] = useState(false);
  const [logoutLoading, setLogoutLoading] = useState(false);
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
  const [notifItems, setNotifItems] = useState(() => {
    try {
      return getNotifications(getCurrentInstructorUser().id);
    } catch {
      return [];
    }
  });
  const [notifUnread, setNotifUnread] = useState(() => {
    try {
      return getUnreadNotificationCount(getCurrentInstructorUser().id);
    } catch {
      return 0;
    }
  });
  const [inboxUnread, setInboxUnread] = useState(() => {
    try {
      return getUnreadMessageCount(getCurrentInstructorUser().id);
    } catch {
      return 0;
    }
  });
  const sessionUid = authUser?.id ?? null;
  const bellRemote = useRemoteBellLayer(sessionUid);
  const inboxRemoteHeader = useRemoteInboxLayer(sessionUid, resolveUserName);
  const remoteInboxUnread = inboxRemoteHeader.receivedItems.filter(
    (item) => !item.isRead,
  ).length;
  const totalInboxUnread = inboxUnread + remoteInboxUnread;
  const bellItems = mergeNotificationLists(notifItems, bellRemote.remoteItems);
  const bellUnread = bellItems.filter((item) => !item.isRead).length;
  useEffect(() => {
    void bellRemote.refresh();
  }, [bellRemote.refresh]);
  useEffect(() => {
    void inboxRemoteHeader.refresh();
  }, [inboxRemoteHeader.refresh]);
  useEffect(() => {
    if (!sessionUid) return;
    void bellRemote.refresh();
  }, [bellRemote.refresh, inboxRemoteHeader.receivedItems, sessionUid]);
  const refreshInstructorComms = () => {
    try {
      const uid = getCurrentInstructorUser().id;
      setNotifItems(getNotifications(uid));
      setNotifUnread(getUnreadNotificationCount(uid));
      setInboxUnread(getUnreadMessageCount(uid));
    } catch {}
  };
  return (
    <div className="sticky top-0 z-30">
      <header className="relative flex h-[76px] items-center justify-between border-b border-[#eee9e2] bg-white px-5 sm:px-8">
        <div className="flex items-center gap-3">
          {!hideMenuButton && (
            <button
              className="rounded-lg p-2 md:hidden"
              onClick={openMenu}
              aria-label="Open menu"
            >
              <Menu size={20} />
            </button>
          )}
          <label className="relative hidden h-10 w-[300px] items-center gap-2 rounded-lg !bg-[#faf9f7] px-3 text-xs !text-[#a19c94] sm:flex">
            <Search size={15} />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search classes or attendance..."
              aria-label="Search classes or attendance"
              className="w-full !bg-transparent !text-[#57534e] outline-none placeholder:!text-[#a19c94]"
            />
          </label>
        </div>
        <div ref={menuRef} className="relative flex items-center gap-2">
          <button
            onClick={(e) => revealThemeChange(() => setDarkMode(!darkMode), { x: e.clientX, y: e.clientY })}
            className="rounded-lg p-2 text-[#77736d] transition hover:bg-[#f7f3ed]"
            aria-label="Toggle theme"
          >
            {darkMode ? <Sun size={17} /> : <Moon size={17} />}
          </button>
          <CommsCenter sessionUid={sessionUid} localUserId={getCurrentInstructorUser().id} onInboxOpen={onInboxOpen} inboxOpen={inboxOpen} />
          <div className="hidden items-center rounded-lg bg-[#faf9f7] px-3 py-1.5 text-right sm:block">
            <span className="block max-w-[160px] truncate text-[11px] font-bold text-[#3f51c5]">{topbarName}</span>
            <span className="block text-[9px] uppercase tracking-widest text-[#8c877f]">Instructor</span>
          </div>
          <button
            onClick={() => {
              setProfileOpen(!profileOpen);
              setNotifOpen(false);
            }}
            className="flex items-center gap-2 rounded-lg p-1.5 transition hover:bg-[#f7f3ed]"
            aria-expanded={profileOpen}
            aria-label="Open account menu"
          >
            <div className="grid h-9 w-9 place-items-center overflow-hidden rounded-full bg-indigo-100 text-xs font-bold text-[#3f51c5]">
              <PhotoOrInitials src={topbarPhoto} name={topbarName} initials={topbarInitials} className="h-full w-full object-cover" />
            </div>
            <ChevronDown size={14} className="text-[#8c877f]" />
          </button>
          {profileOpen && (
            <div className="absolute right-0 top-12 z-50 w-56 overflow-hidden rounded-xl border border-[#ebe7e1] bg-white shadow-xl">
              <div className="border-b border-[#f0ece7] bg-[#faf9f7] px-4 py-3">
                <div className="flex items-center gap-3">
                  <div className="grid h-10 w-10 place-items-center overflow-hidden rounded-full bg-indigo-100 text-xs font-bold text-[#3f51c5]">
                    <PhotoOrInitials src={topbarPhoto} name={topbarName} initials={topbarInitials} className="h-full w-full object-cover" />
                  </div>
                  <div className="min-w-0">
                    <strong className="block truncate text-xs">{topbarName}</strong>
                    <span className="block truncate text-[10px] text-[#77736d]">{topbarEmail}</span>
                  </div>
                </div>
              </div>
              <div className="p-2">
                <Link to="/instructor/profile" onClick={() => setProfileOpen(false)} className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs hover:bg-[#f7f3ed]"><UserRound size={14} className="text-[#8c877f]" /> View my profile</Link>
                <Link to="/instructor/people" onClick={() => setProfileOpen(false)} className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs hover:bg-[#f7f3ed]"><Users size={14} className="text-[#8c877f]" /> People</Link>
                <div className="my-2 border-t border-[#f0ece7]" />
                <button
                  onClick={() => { setProfileOpen(false); setLogoutOpen(true); }}
                  className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs text-rose-600 hover:bg-rose-50"
                  aria-label="Log out"
                >
                  Sign out
                </button>
              </div>
            </div>
          )}
        </div>
      </header>
      {logoutLoading && (
        <div className="fixed inset-0 z-[90] grid place-items-center bg-[#111216]/35 p-5">
          <div
            role="status"
            className="animate-modal rounded-2xl bg-white px-7 py-6 text-center shadow-2xl"
          >
            <div className="mx-auto h-7 w-7 animate-spin rounded-full border-2 border-[#dbe0ff] border-t-[#3f51c5]" />
            <p className="mt-3 font-display text-sm font-bold">
              Signing you out...
            </p>
          </div>
        </div>
      )}
      {logoutOpen && (
        <LogoutDialog
          close={() => setLogoutOpen(false)}
          confirm={async () => {
            setLogoutOpen(false);
            setLogoutLoading(true);
            await signOut();
            setLogoutLoading(false);
            toast.success("Logout successful", {
              description: "Returning to the login screen...",
              duration: 1600,
            });
            navigate("/login");
          }}
        />
      )}
    </div>
  );
}
function PageHeader({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <div>
      <h1 className="font-display text-2xl font-extrabold tracking-tight sm:text-3xl">
        <LineReveal lines={[title]} />
      </h1>
      <Reveal delay={0.15} y={10}>
        <p className="mt-2 text-sm text-[#8c877f]">{description}</p>
      </Reveal>
    </div>
  );
}
/** Picture banner at the top of Take Attendance. */
/** Buddy reminders for an instructor: classes started today with nothing recorded, and the next class within 30 minutes. */
function instructorBuddyFacts(snapshot: AcademySnapshot | null | undefined, now: Date): BuddyFacts {
  if (!snapshot) return { classCount: 0 };
  const subjects = new Map(snapshot.subjects.map((s) => [s.id, s]));
  const label = (classId: string) => {
    const c = snapshot.classes.find((x) => x.id === classId);
    const code = c ? subjects.get(c.subject_id)?.subject_code ?? "" : "";
    return `${code}${c?.set_name ? ` (Set ${c.set_name})` : ""}`.trim() || "A class";
  };
  let pendingToday: string[] = [];
  try {
    pendingToday = findPendingToday(snapshot, now).map((p) => label(p.classId));
  } catch {
    pendingToday = [];
  }
  const nowMin = now.getHours() * 60 + now.getMinutes();
  let upcoming: BuddyFacts["upcoming"] = null;
  for (const c of snapshot.classes) {
    if (weekdayIndex(c.day) !== now.getDay()) continue;
    const start = timeToMinutes(c.start_time);
    if (start === null || start <= nowMin || start - nowMin > 30) continue;
    const t = new Date(now);
    t.setHours(Math.floor(start / 60), start % 60, 0, 0);
    const time = t.toLocaleTimeString("en-PH", { hour: "numeric", minute: "2-digit" });
    if (!upcoming) upcoming = { label: label(c.id), time };
  }
  return { classCount: snapshot.classes.length, pendingToday, upcoming };
}
function InstructorHero({ classCount, snapshot }: { classCount: number; snapshot?: AcademySnapshot | null }) {
  const { profile } = useAuth();
  const part = useDayPart();
  const name = ((profile?.first_name || profile?.full_name || "").trim().split(/\s+/)[0]) || "there";
  const greeting = greetingFor(part);
  const [factsTick, setFactsTick] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setFactsTick((t) => t + 1), 60_000);
    return () => window.clearInterval(id);
  }, []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const facts = useMemo(() => instructorBuddyFacts(snapshot, new Date()), [snapshot, factsTick]);
  return (
    <section className="pro-hero" data-part={part} style={{ minHeight: 260 }}>
      <HeroScene part={part} />
      <div className="relative z-10 flex min-h-[260px] flex-col justify-between gap-6 p-7 sm:p-9">
        <div className="flex flex-wrap gap-2">
          <LiveClockChip />
          <span className="pro-chip"><BookOpen size={14} /> {classCount} assigned {classCount === 1 ? "class" : "classes"}</span>
        </div>
        <div>
          <h1 className="pro-hero-title">
            <LineReveal lines={[`${greeting},`, <span key="n" className="pro-serif" style={{ fontSize: "1.12em" }}>{name}.</span>]} />
          </h1>
          <Reveal delay={0.35}>
            <p className="mt-3 max-w-lg text-[15px] leading-7 text-white/75">Pick a session, class and date below to record today&apos;s attendance.</p>
          </Reveal>
        </div>
      </div>
      <CampusBuddy role="instructor" name={name} part={part} userKey={profile?.id ?? ""} facts={facts} size={112} />
    </section>
  );
}
function Badge({
  children,
  tone = "neutral",
}: {
  children: string;
  tone?: string;
}) {
  const styles: Record<string, string> = {
    neutral: "bg-slate-100 text-slate-600",
    success: "bg-emerald-50 text-emerald-700",
    warning: "bg-amber-50 text-amber-700",
    blue: "bg-indigo-50 text-[#3f51c5]",
  };
  return (
    <span
      className={`rounded-full px-2 py-1 text-[10px] font-bold ${styles[tone] || styles.neutral}`}
    >
      {children}
    </span>
  );
}
function ClassCard({
  item,
  onStart,
}: {
  item: ClassItem;
  onStart: () => void;
}) {
  const isToday = item.day === new Date().toLocaleDateString("en-US", { weekday: "long" });
  return (
    <article className="lift rounded-xl border border-[#ebe7e1] bg-white p-5 shadow-card">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="grid h-11 w-11 place-items-center rounded-xl bg-indigo-50 font-display text-xs font-extrabold text-[#3f51c5]">
            {item.code.slice(0, 2)}
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-display text-lg font-bold">
                {item.code}
              </span>
              {isToday ? (
                <Badge tone="blue">Today</Badge>
              ) : (
                <Badge>Upcoming</Badge>
              )}
            </div>
            <p className="mt-1 text-sm font-semibold">{item.title}</p>
          </div>
        </div>
        <Badge
          tone={
            item.status === "Submitted"
              ? "success"
              : item.status === "In progress"
                ? "warning"
                : "neutral"
          }
        >
          {item.status}
        </Badge>
      </div>
      <div className="mt-5 grid gap-3 text-xs text-[#77736d] sm:grid-cols-2">
        <span className="flex items-center gap-2">
          <Clock3 size={14} className="text-[#3f51c5]" />
          {item.schedule}
        </span>
        <span className="flex items-center gap-2">
          <Users size={14} className="text-[#3f51c5]" />
          {item.section} · {item.students.length} students
        </span>
        <span className="flex items-center gap-2">
          <BookOpen size={14} className="text-[#3f51c5]" />
          {item.room}
        </span>
        <span className="flex items-center gap-2">
          <UserRound size={14} className="text-[#3f51c5]" />
          Instructor: {item.instructor}
        </span>
      </div>
      {isToday && item.status !== "Submitted" && (
        <button
          onClick={onStart}
          className="mt-5 flex w-full items-center justify-center gap-2 rounded-lg bg-[#3f51c5] py-3 text-xs font-bold text-white transition hover:-translate-y-0.5 hover:bg-[#303fae]"
        >
          <CalendarCheck size={15} />{" "}
          {item.status === "In progress"
            ? "Continue Today's Class"
            : "Start Today's Class"}
        </button>
      )}
    </article>
  );
}
function AttendanceSession({
  item,
  onDone,
}: {
  item: ClassItem;
  onDone: (session: Session, records: AttendanceRecord[]) => void;
}) {
  const [step, setStep] = useState<"verify" | "take" | "review">("verify");
  const [search, setSearch] = useState("");
  const [statuses, setStatuses] = useState<Record<string, Status>>({});
  const [saving, setSaving] = useState(false);
  const { user: modalUser } = useAuth();
  const filtered = item.students.filter(
    (x) =>
      x.name.toLowerCase().includes(search.toLowerCase()) ||
      x.studentId.includes(search),
  );
  const counts = (Object.values(statuses) as Status[]).reduce(
    (a, x) => ({ ...a, [x.toLowerCase()]: (a[x.toLowerCase()] || 0) + 1 }),
    { present: 0, late: 0, absent: 0 },
  );
  const isoDate = todayKey();
  const date = new Date().toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
  const startedAt = new Date().toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const sess = await findSession(supabase, item.id, isoDate);
        if (!sess || cancelled) return;
        const { data, error } = await supabase
          .from("attendance_records")
          .select("student_id,status")
          .eq("session_id", sess.id);
        if (error || cancelled) return;
        const uuidToRoster = new Map(
          item.students.filter((s) => s.uuid).map((s) => [s.uuid as string, s.id]),
        );
        const loaded: Record<string, Status> = {};
        for (const row of ((data ?? []) as Array<{ student_id: string; status: string }>)) {
          const rid = uuidToRoster.get(row.student_id);
          if (!rid) continue;
          const normalized = normalizeStatus(row.status);
          loaded[rid] = (normalized === "Excused" ? "Absent" : normalized) as Status;
        }
        // Default unmarked students to Absent — never blank in the display.
        for (const s of item.students) {
          if (!loaded[s.id]) loaded[s.id] = "Absent";
        }
        if (!cancelled) setStatuses(loaded);
      } catch {
        /* start unmarked; user can retry by reopening */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [item.id, isoDate]);
  const records = item.students.map(
    (student, index) =>
      ({
        id: index,
        student: student.name,
        studentId: student.studentId,
        course: item.code,
        section: item.section,
        date,
        time: startedAt,
        status: statuses[student.id] || "Absent",
        recordedBy: item.instructor,
        verification: "Needs review",
      }) as AttendanceRecord,
  );
  const submit = async () => {
    const instructorId = modalUser?.id ?? null;
    if (!instructorId) {
      toast.error("Your session is missing its account reference. Please sign in again.");
      return;
    }
    const withoutUuid = item.students.filter((s) => !s.uuid);
    if (withoutUuid.length > 0) {
      toast.error("Some roster rows are missing database references. Refresh and try again.");
      return;
    }
    setSaving(true);
    try {
      // Explicit submission: marked students keep their status, every
      // unmarked student is recorded Absent for this session.
      const entries = item.students.map((student) => ({
        studentId: student.uuid as string,
        status: (statuses[student.id] || "Absent") as Status,
      }));
      const { sessionId } = await saveSessionAttendance(supabase, {
        classId: item.id,
        date: isoDate,
        instructorId,
        entries,
      });
      await reportSession(supabase, { sessionId, instructorId });
      onDone(
        {
          id: sessionId,
          course: item.code,
          section: item.section,
          instructor: item.instructor,
          date,
          scheduledTime: item.schedule,
          startedAt,
          status: "Submitted",
          submittedAt: new Date().toLocaleString(),
        },
        records,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't submit attendance.");
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#111216]/60 p-4">
      <div className="animate-modal max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl">
        <div className="flex items-start justify-between">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-widest text-[#3f51c5]">
              {step === "verify"
                ? "Class verification"
                : step === "take"
                  ? "Take attendance"
                  : "Review submission"}
            </p>
            <h2 className="mt-1 font-display text-xl font-extrabold">
              {item.code} · {item.section}
            </h2>
            <p className="mt-1 text-xs text-[#8c877f]">
              {item.title} · {item.schedule}
            </p>
          </div>
          <button onClick={() => onDone({} as Session, [])} aria-label="Close">
            <X size={18} />
          </button>
        </div>
        {step === "verify" && (
          <div className="mt-7">
            <div className="rounded-xl border border-indigo-100 bg-indigo-50/60 p-5">
              <div className="flex gap-3">
                <ShieldCheck className="shrink-0 text-[#3f51c5]" size={20} />
                <div>
                  <h3 className="text-sm font-bold">
                    Verify this class session
                  </h3>
                  <p className="mt-1 text-xs leading-5 text-[#5d638d]">
                    You are starting this class as <b>{item.instructor}</b>.
                    This creates session evidence for the assigned class; it
                    does not prove physical presence with absolute certainty.
                  </p>
                </div>
              </div>
            </div>
            <div className="mt-5 grid gap-3 text-xs sm:grid-cols-2">
              <div className="rounded-lg bg-[#faf8f4] p-3">
                <span className="text-[#99938b]">Date</span>
                <b className="mt-1 block">{date}</b>
              </div>
              <div className="rounded-lg bg-[#faf8f4] p-3">
                <span className="text-[#99938b]">Scheduled time</span>
                <b className="mt-1 block">{item.schedule}</b>
              </div>
            </div>
            <button
              onClick={() => setStep("take")}
              className="mt-6 w-full rounded-lg bg-[#3f51c5] py-3 text-xs font-bold text-white"
            >
              Confirm and start session
            </button>
          </div>
        )}
        {step === "take" && (
          <div className="mt-6">
            <div className="grid grid-cols-4 gap-2">
              {[
                ["Present", counts.present, "text-emerald-700"],
                ["Late", counts.late, "text-amber-700"],
                ["Absent", counts.absent, "text-rose-700"],
                ["Total", item.students.length, "text-[#3f51c5]"],
              ].map(([label, value, color]) => (
                <div
                  key={label as string}
                  className="rounded-lg bg-[#faf8f4] p-2 text-center"
                >
                  <b className={`block text-lg ${color}`}>{value}</b>
                  <span className="text-[9px] text-[#99938b]">{label}</span>
                </div>
              ))}
            </div>
            <div className="mt-5 flex items-center gap-2 rounded-lg border border-[#e5ded5] px-3">
              <Search size={14} className="text-[#99938b]" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search students..."
                className="w-full py-3 text-xs outline-none"
              />
            </div>
            <div className="mt-4 space-y-2">
              {filtered.map((student) => (
                <div
                  key={student.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#eee9e2] p-3"
                >
                  <div>
                    <b className="block text-xs">{student.name}</b>
                    <span className="text-[10px] text-[#99938b]">
                      {student.studentId}
                    </span>
                  </div>
                  <div className="flex gap-1">
                    {(["Present", "Late", "Absent"] as Status[]).map(
                      (status) => (
                        <button
                          key={status}
                          onClick={() =>
                            setStatuses((s) => ({ ...s, [student.id]: status }))
                          }
                          className={`rounded-md px-2 py-2 text-[10px] font-bold transition ${statuses[student.id] === status ? "bg-[#3f51c5] text-white" : "bg-[#f7f5f0] text-[#77736d] hover:bg-indigo-50"}`}
                        >
                          {status}
                        </button>
                      ),
                    )}
                  </div>
                </div>
              ))}
            </div>
            <button
              onClick={() => setStep("review")}
              className="mt-5 w-full rounded-lg bg-[#3f51c5] py-3 text-xs font-bold text-white"
            >
              Review attendance
            </button>
          </div>
        )}
        {step === "review" && (
          <div className="mt-6">
            <div className="rounded-xl border border-[#ebe7e1] p-4">
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                {[
                  ["Present", counts.present],
                  ["Late", counts.late],
                  ["Absent", counts.absent],
                ].map(([label, value]) => (
                  <div key={label as string}>
                    <span className="text-[10px] text-[#99938b]">{label}</span>
                    <b className="mt-1 block font-display text-xl">{value}</b>
                  </div>
                ))}
              </div>
              <div className="mt-4 border-t border-[#eee9e2] pt-4 text-xs text-[#77736d]">
                Total students: <b>{item.students.length}</b> · Instructor:{" "}
                <b>{item.instructor}</b> · {date}
              </div>
            </div>
            <div className="mt-5 flex gap-2">
              <button
                onClick={() => setStep("take")}
                className="flex-1 rounded-lg border border-[#e5ded5] py-3 text-xs font-bold"
              >
                Back / Edit
              </button>
              <button
                onClick={submit}
                disabled={saving}
                className="flex-1 rounded-lg bg-[#3f51c5] py-3 text-xs font-bold text-white disabled:opacity-60"
              >
                {saving ? "Submitting…" : "Submit Attendance"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
function ReferenceProfilePage() {
  return <MyProfile legacyKey={instructorProfileKey} legacyEvent={instructorProfileUpdatedEvent} />;
}
function ProfilePage() {
  const [profile, setProfile] = useState<InstructorProfile>(
    readInstructorProfile,
  );
  const [saved, setSaved] = useState(false);
  const { profile: authProfile, user: authUser } = useAuth();
  const fmtAccountDate = (value?: string | null) => {
    if (!value) return "—";
    const stamp = Date.parse(value);
    return Number.isNaN(stamp) ? "—" : new Date(stamp).toLocaleDateString();
  };
  const accountUsername = (authProfile?.username || "").trim() || "—";
  const accountStatus = (
    (authProfile?.account_status || "active").trim() || "active"
  ).replace(/^\w/, (c) => c.toUpperCase());
  const accountMethod =
    authProfile?.auth_provider === "google" ? "Google" : "Email / Password";
  const accountRoleLabel =
    authProfile?.role === "admin"
      ? "Administrator"
      : authProfile?.role === "instructor"
        ? "Instructor"
        : profile.role || "—";
  useEffect(() => {
    const name = (authProfile?.full_name || "").trim();
    const email = (authProfile?.email || authUser?.email || "").trim();
    const photo = (authProfile?.avatar_url || "").trim();
    if (!name && !email && !photo) return;
    setProfile((current) => {
      let next = current;
      if (
        (current.name === defaultInstructorProfile.name ||
          fakeInstructorNames.has(current.name || "") ||
          !current.name.trim()) &&
        name
      )
        next = { ...next, name };
      if (
        (current.email === defaultInstructorProfile.email ||
          !current.email.trim()) &&
        email
      )
        next = { ...next, email };
      if (!current.photo && photo) next = { ...next, photo };
      if (next !== current) {
        try {
          localStorage.setItem(instructorProfileKey, JSON.stringify(next));
        } catch {
          /* keep in-memory only */
        }
        window.dispatchEvent(new Event(instructorProfileUpdatedEvent));
      }
      return next;
    });
  }, [
    authProfile?.full_name,
    authProfile?.email,
    authUser?.email,
    authProfile?.avatar_url,
  ]);
  const update = (field: keyof InstructorProfile, value: string) =>
    setProfile((current) => ({ ...current, [field]: value }));
  const uploadPhoto = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => update("photo", String(reader.result));
    reader.readAsDataURL(file);
  };
  const uploadCover = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => update("coverPhoto", String(reader.result));
    reader.readAsDataURL(file);
  };
  const save = () => {
    localStorage.setItem(instructorProfileKey, JSON.stringify(profile));
    window.dispatchEvent(new Event(instructorProfileUpdatedEvent));
    setSaved(true);
    window.setTimeout(() => setSaved(false), 1800);
  };
  return (
    <main className="p-5 sm:p-8">
      <PageHeader
        title="Instructor Profile"
        description="Manage your profile photo and personal information."
      />
      <div className="mt-6 grid max-w-4xl gap-5 lg:grid-cols-[260px_1fr]">
        <section className="rounded-xl border border-[#ebe7e1] bg-white p-6 text-center shadow-card">
          <div className="mx-auto grid h-28 w-28 place-items-center overflow-hidden rounded-full bg-indigo-50 font-display text-2xl font-extrabold text-[#3f51c5]">
            {profile.photo ? (
              <img
                src={profile.photo}
                alt={`${profile.name} profile`}
                className="h-full w-full object-cover"
              />
            ) : (
              profile.name
                .split(" ")
                .map((part) => part[0])
                .join("")
                .slice(0, 2)
            )}
          </div>
          <label className="mt-5 inline-flex cursor-pointer items-center rounded-lg border border-[#dfe3ff] px-4 py-2.5 text-xs font-bold text-[#3f51c5] transition hover:bg-indigo-50">
            Upload picture
            <input
              type="file"
              accept="image/*"
              onChange={uploadPhoto}
              className="sr-only"
            />
          </label>
          <p className="mt-3 text-[11px] leading-5 text-[#8c877f]">
            Use a clear profile photo. JPG, PNG, or WEBP.
          </p>
        </section>
        <section className="rounded-xl border border-[#ebe7e1] bg-white p-6 shadow-card">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="text-xs font-bold">
              Full name
              <input
                value={profile.name}
                onChange={(event) => update("name", event.target.value)}
                className="mt-2 w-full rounded-lg border border-[#e5ded5] p-3 text-sm outline-none focus:border-[#3f51c5]"
              />
            </label>
            <label className="text-xs font-bold">
              Role
              <input
                value={profile.role}
                onChange={(event) => update("role", event.target.value)}
                className="mt-2 w-full rounded-lg border border-[#e5ded5] p-3 text-sm outline-none focus:border-[#3f51c5]"
              />
            </label>
            <label className="text-xs font-bold">
              Department
              <input
                value={profile.department}
                onChange={(event) => update("department", event.target.value)}
                className="mt-2 w-full rounded-lg border border-[#e5ded5] p-3 text-sm outline-none focus:border-[#3f51c5]"
              />
            </label>
            <label className="text-xs font-bold">
              Email address
              <input
                type="email"
                value={profile.email}
                onChange={(event) => update("email", event.target.value)}
                className="mt-2 w-full rounded-lg border border-[#e5ded5] p-3 text-sm outline-none focus:border-[#3f51c5]"
              />
            </label>
            <label className="text-xs font-bold">
              Department membership number
              <input
                value={profile.membershipNumber}
                onChange={(event) =>
                  update("membershipNumber", event.target.value)
                }
                placeholder="e.g. RMMC-INS-001"
                className="mt-2 w-full rounded-lg border border-[#e5ded5] p-3 text-sm outline-none focus:border-[#3f51c5]"
              />
            </label>
            <label className="text-xs font-bold sm:col-span-2">
              Short bio
              <textarea
                value={profile.bio}
                onChange={(event) => update("bio", event.target.value)}
                rows={4}
                className="mt-2 w-full resize-none rounded-lg border border-[#e5ded5] p-3 text-sm outline-none focus:border-[#3f51c5]"
              />
            </label>
          </div>
          <div className="mt-6 flex items-center justify-end gap-3">
            <span className="text-xs font-semibold text-emerald-600">
              {saved ? "Profile saved" : ""}
            </span>
            <button
              onClick={save}
              className="rounded-lg bg-[#3f51c5] px-5 py-2.5 text-xs font-bold text-white shadow-lg shadow-indigo-100 transition hover:-translate-y-0.5 hover:bg-[#303fae]"
            >
              Save profile
            </button>
          </div>
        </section>
        <section className="mx-auto mt-5 max-w-4xl rounded-3xl border border-[#ebe7e1] bg-[#f7f5f0] p-6 shadow-card sm:p-10">
          <div>
            <h2 className="font-display text-lg font-bold">Account</h2>
            <p className="mt-1 text-xs text-[#8c877f]">
              Live data from your RMMC-MI account.
            </p>
          </div>
          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            <div className="flex items-center gap-4 rounded-2xl border border-[#ebe7e1] bg-[#faf8f4] p-4">
              <div className="grid h-10 w-10 place-items-center rounded-full bg-indigo-50 text-[#3f51c5]">
                <UserRound size={19} />
              </div>
              <div>
                <p className="text-sm font-semibold">{accountUsername}</p>
                <p className="mt-0.5 text-xs text-[#8c877f]">Username</p>
              </div>
            </div>
            <div className="flex items-center gap-4 rounded-2xl border border-[#ebe7e1] bg-[#faf8f4] p-4">
              <div className="grid h-10 w-10 place-items-center rounded-full bg-indigo-50 text-[#3f51c5]">
                <ShieldCheck size={19} />
              </div>
              <div>
                <p className="text-sm font-semibold">{accountRoleLabel}</p>
                <p className="mt-0.5 text-xs text-[#8c877f]">Role</p>
              </div>
            </div>
            <div className="flex items-center gap-4 rounded-2xl border border-[#ebe7e1] bg-[#faf8f4] p-4">
              <div className="grid h-10 w-10 place-items-center rounded-full bg-indigo-50 text-[#3f51c5]">
                <KeyRound size={19} />
              </div>
              <div>
                <p className="text-sm font-semibold">{accountStatus}</p>
                <p className="mt-0.5 text-xs text-[#8c877f]">Account status</p>
              </div>
            </div>
            <div className="flex items-center gap-4 rounded-2xl border border-[#ebe7e1] bg-[#faf8f4] p-4">
              <div className="grid h-10 w-10 place-items-center rounded-full bg-indigo-50 text-[#3f51c5]">
                <LockKeyhole size={19} />
              </div>
              <div>
                <p className="text-sm font-semibold">{accountMethod}</p>
                <p className="mt-0.5 text-xs text-[#8c877f]">Sign-in method</p>
              </div>
            </div>
            <div className="flex items-center gap-4 rounded-2xl border border-[#ebe7e1] bg-[#faf8f4] p-4">
              <div className="grid h-10 w-10 place-items-center rounded-full bg-indigo-50 text-[#3f51c5]">
                <Palette size={19} />
              </div>
              <div>
                <p className="text-sm font-semibold">
                  {fmtAccountDate(authProfile?.created_at)}
                </p>
                <p className="mt-0.5 text-xs text-[#8c877f]">Member since</p>
              </div>
            </div>
            <div className="flex items-center gap-4 rounded-2xl border border-[#ebe7e1] bg-[#faf8f4] p-4">
              <div className="grid h-10 w-10 place-items-center rounded-full bg-indigo-50 text-[#3f51c5]">
                <Smartphone size={19} />
              </div>
              <div>
                <p className="text-sm font-semibold">
                  {fmtAccountDate(authProfile?.last_login_at)}
                </p>
                <p className="mt-0.5 text-xs text-[#8c877f]">Last login</p>
              </div>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}

function ConnectedFacultyCodeFields() {
  const [profile, setProfile] = useState<InstructorProfile>(
    readInstructorProfile,
  );
  const [code, setCode] = useState(profile.facultyCode);
  const [message, setMessage] = useState("");
  const [connected, setConnected] = useState<FacultyCodeRecord | null>(() =>
    profile.connectedSchool
      ? {
          code: profile.facultyCode,
          facultyName: profile.connectedFacultyName,
          membershipNumber: profile.connectedMembershipNumber,
          department: profile.connectedDepartment,
          school: profile.connectedSchool,
          classCode: profile.connectedClassCode,
          subjectLoad: profile.connectedSubjectLoad,
          createdAt: "",
        }
      : null,
  );
  const connect = () => {
    const record = findFacultyCode(code);
    if (!record) {
      setConnected(null);
      setMessage(
        "Faculty code not found. Ask the administrator for the correct code.",
      );
      return;
    }
    const nextProfile = {
      ...profile,
      facultyCode: record.code,
      connectedFacultyName: record.facultyName,
      connectedMembershipNumber: record.membershipNumber,
      connectedDepartment: record.department,
      connectedSchool: record.school,
      connectedClassCode: record.classCode,
      connectedSubjectLoad: record.subjectLoad,
      department: record.department,
      classCode: record.classCode,
      subjectLoad: record.subjectLoad,
    };
    setProfile(nextProfile);
    setConnected(record);
    setMessage("Faculty membership connected successfully.");
    localStorage.setItem(instructorProfileKey, JSON.stringify(nextProfile));
    window.dispatchEvent(new Event(instructorProfileUpdatedEvent));
  };
  return (
    <section className="mx-auto mt-5 max-w-5xl rounded-3xl border border-[#ebe7e1] bg-[#f7f5f0] p-6 shadow-card sm:p-10">
      <div>
        <h2 className="font-display text-lg font-bold">Faculty membership</h2>
        <p className="mt-1 text-xs text-[#8c877f]">
          Enter the faculty code provided by the administrator to connect your
          instructor profile.
        </p>
      </div>
      <div className="mt-5 flex gap-2">
        <input
          value={code}
          onChange={(event) => {
            setCode(event.target.value.toUpperCase());
            setMessage("");
          }}
          placeholder="FAC-IT-001"
          className="min-w-0 flex-1 rounded-lg border border-[#e5ded5] bg-white p-3 text-sm outline-none focus:border-[#3f51c5]"
        />
        <button
          type="button"
          onClick={connect}
          className="rounded-lg bg-[#3f51c5] px-4 text-xs font-bold text-white"
        >
          Connect
        </button>
      </div>
      {message && (
        <p
          className={`mt-3 text-xs font-bold ${connected ? "text-emerald-600" : "text-rose-600"}`}
        >
          {message}
        </p>
      )}
      {connected && (
        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          <label className="text-xs font-bold">
            Faculty name
            <input
              readOnly
              value={connected.facultyName}
              className="mt-2 w-full rounded-lg border border-[#e5ded5] bg-[#eeeae3] p-3 text-sm text-[#77736d]"
            />
          </label>
          <label className="text-xs font-bold">
            Membership number
            <input
              readOnly
              value={connected.membershipNumber}
              className="mt-2 w-full rounded-lg border border-[#e5ded5] bg-[#eeeae3] p-3 text-sm text-[#77736d]"
            />
          </label>
          <label className="text-xs font-bold">
            Department
            <input
              readOnly
              value={connected.department}
              className="mt-2 w-full rounded-lg border border-[#e5ded5] bg-[#eeeae3] p-3 text-sm text-[#77736d]"
            />
          </label>
          <label className="text-xs font-bold">
            School
            <input
              readOnly
              value={connected.school}
              className="mt-2 w-full rounded-lg border border-[#e5ded5] bg-[#eeeae3] p-3 text-sm text-[#77736d]"
            />
          </label>
          <label className="text-xs font-bold">
            Class / subject code
            <input
              readOnly
              value={connected.classCode || "Not assigned"}
              className="mt-2 w-full rounded-lg border border-[#e5ded5] bg-[#eeeae3] p-3 text-sm text-[#77736d]"
            />
          </label>
          <label className="text-xs font-bold">
            Subject load
            <input
              readOnly
              value={connected.subjectLoad || "Not assigned"}
              className="mt-2 w-full rounded-lg border border-[#e5ded5] bg-[#eeeae3] p-3 text-sm text-[#77736d]"
            />
          </label>
        </div>
      )}
    </section>
  );
}
function HistoryPage({ query }: { query: string }) {
  const dataset = useInstructorDataset();
  if (window.location.pathname === "/instructor/profile")
    return (
      <>
        <ReferenceProfilePage />
        <ConnectedFacultyCodeFields />
      </>
    );
  if (dataset.isLoading) return <InstructorLoadingPanel label="attendance history" />;
  if (dataset.error) return <InstructorErrorPanel error={dataset.error} onRetry={dataset.retry} />;
  const classById = new Map(dataset.loads.map((c) => [c.id, c]));
  const sessions = (dataset.snapshot?.sessions ?? [])
    .slice()
    .sort((a, b) => (a.attendance_date ?? "") < (b.attendance_date ?? "") ? 1 : -1)
    .filter((s) => {
      const c = classById.get(s.class_id);
      const hay = `${c?.subjectCode ?? ""} ${c ? `Set ${c.set}` : ""} ${s.attendance_date ?? ""}`;
      return hay.toLowerCase().includes(query.toLowerCase());
    });
  const formatStamp = (value?: string | null) => {
    if (!value) return "—";
    const stamp = Date.parse(value);
    return Number.isNaN(stamp) ? value : new Date(stamp).toLocaleString();
  };
  return (
    <main className="p-5 sm:p-8">
      <PageHeader
        title="Attendance History"
        description="Review classes conducted and attendance submissions."
      />
      <div className="mt-6 overflow-x-auto rounded-xl border border-[#ebe7e1] bg-white shadow-card">
        <table className="w-full min-w-[720px] text-left text-xs">
          <tbody>
            <tr className="border-b border-[#f0ece7] text-[10px] uppercase tracking-wider text-[#9c968e]">
              <th className="p-4">Class</th>
              <th>Date</th>
              <th>Started</th>
              <th>Submitted</th>
              <th>Status</th>
            </tr>
            {sessions.length ? (
              sessions.map((s) => {
                const c = classById.get(s.class_id);
                const submitted = dataset.reportedIds.has(s.id);
                return (
                  <tr key={s.id} className="border-b border-[#f5f1ec]">
                    <td className="p-4">
                      <b>{c?.subjectCode ?? "Class"}</b>
                      <span className="ml-2 text-[#99938b]">{c ? `Set ${c.set}` : ""}</span>
                    </td>
                    <td>{s.attendance_date ?? "—"}</td>
                    <td>{formatStamp(s.created_at)}</td>
                    <td>{formatStamp(submitted ? s.updated_at : s.created_at)}</td>
                    <td>
                      <Badge tone="success">Sent to admin</Badge>
                    </td>
                  </tr>
                );
              })
            ) : (
              <tr>
                <td colSpan={5} className="p-12 text-center text-[#8c877f]">
                  <History className="mx-auto mb-3 text-[#d1cbc2]" />
                  {query
                    ? "No matching attendance history."
                    : "No sessions submitted yet."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </main>
  );
}
type Offering = {
  classId: string;
  code: string;
  name: string;
  cn: string;
  year: string;
  set: string;
  room: string;
  schedule: string;
  students: Student[];
};


// ---------------------------------------------------------------------------
// Real instructor dataset (Supabase via @/lib/academic; no mock data).
// Scoping uses the authenticated session user id only. An instructor with
// no assigned classes gets empty loads + an honest empty state, never a
// generated roster.
// ---------------------------------------------------------------------------

interface InstructorDataset {
  userId: string | null;
  instructorName: string;
  instructorEmail: string;
  snapshot: AcademySnapshot | null;
  isLoading: boolean;
  error: AcademyError | null;
  retry: () => void;
  invalidate: () => void;
  loads: ClassOffering[];
  rosterOf: (classId: string) => ClassStudent[];
  sessionsOf: (classId: string) => DbSession[];
  /** Session ids with a submission-ledger row. */
  reportedIds: Set<string>;
  today: string;
}

function useInstructorDataset(): InstructorDataset {
  const { user: authUser, profile: authProfile } = useAuth();
  const userId = authUser?.id ?? null;
  const academy = useInstructorAcademy(userId);
  const snapshot = academy.snapshot;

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
        role: d.role === "Administrator" ? ("Administrator" as const) : ("Instructor" as const),
      })),
    );
  }, [snapshot]);

  const today = useMemo(() => todayKey(), []);

  const loads = useMemo<ClassOffering[]>(() => {
    if (!snapshot) return [];
    const subjects = new Map(snapshot.subjects.map((s) => [s.id, s]));
    const dirMap = new Map(snapshot.directory.map((d) => [d.id, d]));
    return snapshot.classes.map((c) => {
      const roster = snapshot.rosters.get(c.id) ?? [];
      const enriched = enrichClass(c, subjects, dirMap, roster.length);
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
        assignmentStatus: enriched.assignmentStatus,
      };
    });
  }, [snapshot]);

  const rosterOf = useMemo(() => {
    const byClass = new Map<string, ClassStudent[]>();
    if (snapshot) {
      for (const [classId, roster] of snapshot.rosters) {
        byClass.set(
          classId,
          roster.map((s) => ({
            id: `${classId}:${s.student_number}`,
            classId,
            studentId: s.student_number,
            studentName: s.full_name,
            uuid: s.id,
          })),
        );
      }
    }
    return (classId: string): ClassStudent[] => byClass.get(classId) ?? [];
  }, [snapshot]);

  const sessionsOf = useMemo(() => {
    const byClass = new Map<string, DbSession[]>();
    if (snapshot) {
      for (const s of snapshot.sessions) {
        const list = byClass.get(s.class_id) ?? [];
        list.push(s);
        byClass.set(s.class_id, list);
      }
      for (const list of byClass.values()) {
        list.sort((a, b) => (a.attendance_date ?? "") < (b.attendance_date ?? "") ? 1 : -1);
      }
    }
    return (classId: string): DbSession[] => byClass.get(classId) ?? [];
  }, [snapshot]);

  const reportedIds = useMemo(() => {
    const ids = new Set<string>();
    if (snapshot) {
      for (const r of snapshot.reports) {
        if (r.session_id) ids.add(r.session_id);
      }
    }
    return ids;
  }, [snapshot]);

  return {
    userId,
    instructorName: (authProfile?.full_name || "").trim(),
    instructorEmail: (authProfile?.email || authUser?.email || "").trim(),
    snapshot,
    isLoading: academy.isLoading,
    error: academy.error,
    retry: academy.retry,
    invalidate: academy.invalidate,
    loads,
    rosterOf,
    sessionsOf,
    reportedIds,
    today,
  };
}

/** Loading / error gates: failures render as errors with retry, never as empty success. */
function InstructorLoadingPanel({ label }: { label: string }) {
  return <BrandLoader title="Loading" detail={`Getting ${label} from the database.`} />;
}

function InstructorErrorPanel({ error, onRetry }: { error: AcademyError; onRetry: () => void }) {
  return (
    <main className="p-5 sm:p-8">
      <div className="rounded-xl border border-rose-200 bg-white p-10 text-center shadow-card">
        <p className="text-sm font-bold text-[#1f2430]">Unable to load workspace data</p>
        <p className="mx-auto mt-1 max-w-md text-xs text-[#77736d]">{error.message}</p>
        <button onClick={onRetry} className="mt-4 rounded-lg bg-[#3f51c5] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#303fae]">
          Retry
        </button>
      </div>
    </main>
  );
}
function InstructorAttendancePage() {
  const dataset = useInstructorDataset();
  const [session, setSession] = useState("");
  const [semester, setSemester] = useState("");
  const [year, setYear] = useState("");
  const [set, setSet] = useState("");
  const [subject, setSubject] = useState<Offering | null>(null);
  const [date, setDate] = useState(() => todayKey());
  const [present, setPresent] = useState<Record<string, boolean>>({});
  const [statuses, setStatuses] = useState<Record<string, Status>>({});
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [reportConfirm, setReportConfirm] = useState<null | {
    scope: "today" | "all";
  }>(null);
  // Zero-present confirm before saving a held class with everyone absent.
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [cancelConfirmOpen, setCancelConfirmOpen] = useState(false);
  const [dayCancelled, setDayCancelled] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [action, setAction] = useState<"attendance" | "shortage" | "report">(
    "attendance",
  );
  const [shortageOpen, setShortageOpen] = useState(false);
  const [cutoffInput, setCutoffInput] = useState("");
  const [shortageResults, setShortageResults] = useState<Student[]>([]);
  const [selectedShortage, setSelectedShortage] = useState<
    Record<string, boolean>
  >({});
  const [cutoffApplied, setCutoffApplied] = useState(false);
  const [step, setStep] = useState(1);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const screenLoading = false;
  const tabLoading = false;
  const loads = dataset.loads;
  const hasAssignedLoads = loads.length > 0;
  const offerings =
    year && set
      ? loads
          .filter(
            (item) =>
              (!session || item.academicYear === session) &&
              (!semester || item.semester === semester) &&
              (!year || item.yearLevel === year) &&
              (!set || item.set === set),
          )
          .map((item) => offeringOf(item))
      : [];
  function offeringOf(item: ClassOffering): Offering {
    return ({
            classId: item.id,
            code: item.subjectCode,
            name: item.subjectName,
            cn: item.cn,
            year: item.yearLevel,
            set: item.set,
            room: item.room,
            schedule: item.day
              ? `${item.day} · ${timeRange(item.startTime, item.endTime)}`
              : timeRange(item.startTime, item.endTime),
            students: dataset
              .rosterOf(item.id)
              .map((s) => ({
                id: s.id,
                studentId: s.studentId,
                name: s.studentName,
                uuid: s.uuid,
              })),
          });
  }
  // Classes that meet today (from the class schedule), for one-tap opening.
  const todayWeekday = new Date().getDay();
  const todaysLoads = loads
    .filter((l) => weekdaysOf(l.day).includes(todayWeekday))
    .sort((a, b) => (a.startTime || "").localeCompare(b.startTime || ""));
  const openLoad = (l: ClassOffering) => {
    setSession(l.academicYear || "");
    setSemester(l.semester || "");
    setYear(l.yearLevel || "");
    setSet(l.set || "");
    void selectSubject(offeringOf(l));
  };
  // A class picked in Subject loads opens here already selected.
  useEffect(() => {
    if (loads.length === 0) return;
    const id = takePendingClass();
    const l = id ? loads.find((x) => x.id === id) : null;
    if (l) openLoad(l);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loads.length]);
  const [rosterQuery, setRosterQuery] = useState("");
  const markEveryone = (status: Status) => {
    const next: Record<string, Status> = {};
    for (const st of roster) next[st.id] = status;
    setStatuses(next);
    setPresent(Object.fromEntries(roster.map((st) => [st.id, status === "Present"])));
    setDirty(true);
  };
  const clearMarks = () => {
    setStatuses({});
    setPresent({});
    setDirty(true);
  };
  const sessionOptions = Array.from(
    new Set(loads.map((l) => l.academicYear).filter(Boolean)),
  );
  const semesterOptions = Array.from(
    new Set(loads.map((l) => l.semester).filter(Boolean)),
  );
  const yearOptions = Array.from(
    new Set(loads.map((l) => l.yearLevel).filter(Boolean)),
  );
  const setOptions = Array.from(
    new Set(loads.map((l) => l.set).filter(Boolean)),
  );
  const attendanceKey = subject
    ? `${session}|${semester}|${year}|${set}|${subject.code}|${subject.cn}`
    : "";
  const roster = subject?.students || [];
  const classSessions = subject ? dataset.sessionsOf(subject.classId) : [];
  const sessionDateById = useMemo(() => {
    const map = new Map<string, string | null>();
    for (const s of classSessions) map.set(s.id, s.attendance_date ?? null);
    return map;
  }, [subject?.classId, dataset.snapshot]);
  const numberByUuid = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of roster) {
      if (s.uuid) map.set(s.uuid, s.studentId);
    }
    return map;
  }, [subject?.classId, roster.length]);
  // Saved records for this class, mapped onto roster student numbers.
  // Legacy Excused rows are preserved for history but mapped to display and
  // excluded from attended counts (active statuses are Present/Late/Absent).
  const classRecords = useMemo(() => {
    if (!dataset.snapshot || !subject) return [];
    const ids = new Set(classSessions.map((s) => s.id));
    const out: Array<{ studentId: string; status: Status; date: string }> = [];
    for (const r of dataset.snapshot.records) {
      if (!ids.has(r.session_id)) continue;
      const number = numberByUuid.get(r.student_id);
      const d = sessionDateById.get(r.session_id);
      if (!number || !d) continue;
      const normalized = normalizeStatus(r.status);
      const status: Status = normalized === "Excused" ? "Absent" : (normalized as Status);
      out.push({ studentId: number, status, date: d });
    }
    return out;
  }, [dataset.snapshot, subject?.classId, numberByUuid, sessionDateById]);
  const existing = useMemo(
    () => (!subject ? [] : classRecords.filter((r) => r.date === date)),
    [subject?.classId, date, classRecords],
  );
  const presentCount = roster.filter((student) => present[student.id]).length;
  const lateCount = roster.filter(
    (student) => statuses[student.id] === "Late",
  ).length;
  const absentCount = roster.filter(
    (student) => statuses[student.id] === "Absent",
  ).length;
  const markedCount = roster.filter((student) => statuses[student.id]).length;
  // Only Present + Late count as attended; Absent does not. Unmarked students
  // are not counted until submission converts them to Absent.
  const todayRate = roster.length
    ? Math.round(
        ((presentCount + lateCount) / roster.length) * 100,
      )
    : 0;
  const allSessionDates = useMemo(() => {
    if (!subject) return [];
    return Array.from(
      new Set(
        classSessions
          .map((s) => s.attendance_date)
          .filter((d): d is string => !!d && d <= dataset.today),
      ),
    ).sort();
  }, [subject?.classId, classSessions]);
  const allRecords = classRecords;
  const overallPresent = allRecords.filter(
    (record) => record.status === "Present",
  ).length;
  const overallLate = allRecords.filter(
    (record) => record.status === "Late",
  ).length;
  const overallAbsent = allRecords.filter(
    (record) => record.status === "Absent",
  ).length;
  const overallRate = allRecords.length
    ? Math.round(
        ((overallPresent + overallLate) / allRecords.length) *
          100,
      )
    : 0;
  const submittedForClass = useMemo(
    () => classSessions.filter((s) => dataset.reportedIds.has(s.id)),
    [classSessions, dataset.reportedIds],
  );
  const allSessionsReport = submittedForClass.length
    ? { dates: submittedForClass.map((s) => s.attendance_date ?? "") }
    : null;
  const studentAttendedDates = (studentId: string) => {
    const dates = new Set<string>();
    for (const record of allRecords) {
      if (
        record.studentId === studentId &&
        (record.status === "Present" || record.status === "Late")
      ) {
        dates.add(record.date);
      }
    }
    // Unsaved marks never count: a session exists only after Save.
    return dates.size;
  };
  const lowAttendance =
    subject && allSessionDates.length
      ? roster
          .map((student) => ({
            student,
            pct:
              Math.round(
                (studentAttendedDates(student.studentId) /
                  allSessionDates.length) *
                  10000,
              ) / 100,
          }))
          .filter((entry) => entry.pct < 75)
      : [];
  const classCount = roster.length;
  const historicalClassCount = allSessionDates.length;
  const recordedToday = existing.length ? 1 : 0;
  const rate = classCount ? Math.round((presentCount / classCount) * 100) : 0;
  // Live view: once the instructor starts marking (or the date is already
  // saved), the chosen date counts in each student's % right away.
  const includeCurrent = !!subject && !dayCancelled && date <= todayKey() && (dirty || existing.length > 0 || markedCount > 0);
  const savedByStudent = useMemo(() => {
    const map = new Map<string, Array<{ date: string; status: string }>>();
    for (const r of allRecords) {
      const list = map.get(r.studentId) ?? [];
      list.push({ date: r.date, status: r.status });
      map.set(r.studentId, list);
    }
    return map;
  }, [allRecords]);
  const liveFor = (student: Student) =>
    liveRate({
      saved: savedByStudent.get(student.studentId) ?? [],
      heldDates: allSessionDates,
      date,
      current: statuses[student.id],
      includeCurrent,
    });
  const liveClassCount = historicalClassCount + (includeCurrent && !allSessionDates.includes(date) ? 1 : 0);
  const attendancePercentage = (student: Student) => {
    const studentPresentDates = new Set<string>();
    // Saved records from previous sessions.
    for (const record of allRecords) {
      if (
        record.studentId === student.studentId &&
        (record.status === "Present" || record.status === "Late")
      ) {
        studentPresentDates.add(record.date);
      }
    }
    // Total sessions: saved, held sessions dated today or earlier only.
    // Opening the page or choosing a date never adds a session.
    const totalSessionDates = new Set(allSessionDates);
    return totalSessionDates.size
      ? Math.round((studentPresentDates.size / totalSessionDates.size) * 10000) / 100
      : 0;
  };
  const findShortageStudents = () => {
    const cutoff = Number(cutoffInput);
    if (!subject || !Number.isFinite(cutoff)) return;
    const below = roster.filter(
      (student) => attendancePercentage(student) < cutoff,
    );
    setShortageResults(below);
    setSelectedShortage(
      Object.fromEntries(below.map((student) => [student.id, true])),
    );
    setCutoffApplied(true);
  };
  const notifyShortageStudents = () => {
    if (!subject) return;
    const recipients = shortageResults.filter(
      (student) => selectedShortage[student.id],
    );
    const cutoff = Number(cutoffInput);
    const notices = recipients.map((student) => ({
      studentId: student.studentId,
      student: student.name,
      subject: `${subject.code} — ${subject.name}`,
      percentage: attendancePercentage(student),
      cutoff,
      message: `Your current attendance in ${subject.code} — ${subject.name} is ${attendancePercentage(student)}%, which is below the required ${cutoff}% attendance cutoff. Please be aware of your attendance in the succeeding classes.`,
      sender: dataset.instructorEmail || dataset.instructorName || "Instructor",
      sentAt: new Date().toISOString(),
    }));
    localStorage.setItem(
      "rmmc-attendance-shortage-notifications",
      JSON.stringify(notices),
    );
    localStorage.setItem(
      "rmmc-attendance-email-queue",
      JSON.stringify(notices),
    );
    setShortageOpen(false);
    toast.success(
      `${recipients.length} attendance warning${recipients.length === 1 ? "" : "s"} queued for in-system and email delivery.`,
    );
  };
  // Marks stay local until Save: toggling never creates or counts a session.
  const loadDayStatuses = async (
    classId: string,
    dateStr: string,
    rosterList: Student[],
  ): Promise<{ statuses: Record<string, Status>; present: Record<string, boolean> }> => {
    try {
      const day = await fetchDayAttendance(supabase, classId, dateStr);
      setDayCancelled(day.cancelled);
      setDirty(false);
      if (!day.session || day.cancelled) return { statuses: {}, present: {} };
      const uuidToRoster = new Map(rosterList.filter((s) => s.uuid).map((s) => [s.uuid as string, s.id]));
      const loaded: Record<string, Status> = {};
      for (const row of day.records) {
        const rid = uuidToRoster.get(row.student_id);
        if (!rid) continue;
        const normalized = normalizeStatus(row.status);
        // Legacy Excused persists as read-only history mapped to Absent in
        // the active workflow (only Present / Late / Absent are offered).
        loaded[rid] = (normalized === "Excused" ? "Absent" : normalized) as Status;
      }
      // Students without a saved status default to Absent — never blank or
      // unmarked in the final display.
      for (const s of rosterList) {
        if (!loaded[s.id]) loaded[s.id] = "Absent";
      }
      return {
        statuses: loaded,
        present: Object.fromEntries(rosterList.map((s) => [s.id, loaded[s.id] === "Present"])),
      };
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't load saved attendance.");
      return { statuses: {}, present: {} };
    }
  };
  const toggleStudent = (studentId: string, checked: boolean) => {
    const next = { ...statuses };
    // Checkbox is the primary control: checked = Present, unchecked = Absent.
    // This overrides any Late selection from the status dropdown.
    next[studentId] = checked ? "Present" : "Absent";
    setStatuses(next);
    setPresent(
      Object.fromEntries(
        roster.map((student) => [student.id, next[student.id] === "Present"]),
      ),
    );
    setDirty(true);
  };
  const setStudentStatus = (studentId: string, status: Status | "") => {
    const next = { ...statuses };
    if (!status) {
      // Clearing Late: fall back to checkbox state (Present or Absent).
      next[studentId] = present[studentId] ? "Present" : "Absent";
    } else {
      next[studentId] = status;
    }
    setStatuses(next);
    setPresent(
      Object.fromEntries(
        roster.map((student) => [student.id, next[student.id] === "Present"]),
      ),
    );
    setDirty(true);
  };
  const selectSubject = async (item: Offering) => {
    setSubject(item);
    setLoading(true);
    setStep(6);
    setStatuses({});
    setPresent({});
    const loaded = await loadDayStatuses(item.classId, date, item.students);
    setStatuses(loaded.statuses);
    setPresent(loaded.present);
    setLoading(false);
    setStep(7);
    setAction("attendance");
  };
  const changeDate = async (value: string) => {
    if (!value) return;
    setDate(value);
    if (subject) {
      const loaded = await loadDayStatuses(subject.classId, value, roster);
      setStatuses(loaded.statuses);
      setPresent(loaded.present);
    }
  };
  const submit = async () => {
    if (!subject || !dataset.userId || submitting) return;
    if (date > todayKey()) {
      toast.error("Cannot save attendance for a future date.");
      return;
    }
    const withoutUuid = roster.filter((s) => !s.uuid);
    if (withoutUuid.length > 0) {
      toast.error("Some roster rows are missing database references. Refresh and try again.");
      return;
    }
    setSubmitting(true);
    const snapshotStatuses = { ...statuses };
    try {
      // Explicit submission: checked students become Present unless explicitly
      // marked Late (Late is preserved); every remaining unmarked student is
      // recorded Absent now — never before submit.
      const entries = roster.map((student) => ({
        studentId: student.uuid as string,
        status: (snapshotStatuses[student.id] ?? "Absent") as Status,
      }));
      const { sessionId } = await withTimeout(
        saveSessionAttendance(supabase, {
          classId: subject.classId,
          date,
          instructorId: dataset.userId,
          entries,
        }),
        60_000,
        "Attendance submission"
      );
      await withTimeout(reportSession(supabase, { sessionId, instructorId: dataset.userId as string }), 30_000, "Attendance reporting");
      try {
        await logAudit(supabase, {
          userId: dataset.userId,
          action: "attendance.submit",
          description: `Submitted attendance for ${subject.code} on ${date} (${entries.length} students).`,
        });
      } catch {
        /* audit is best-effort */
      }
      // Saving no longer sends notifications: the toast confirms it, and admins are told when the report is sent.
      await refreshAcademyData();
      // Refresh the form from the saved session so Late/Present/Absent states
      // survive a reopen and the monitoring summaries update immediately.
      try {
        const reloaded = await loadDayStatuses(subject.classId, date, roster);
        setStatuses(reloaded.statuses);
        setPresent(reloaded.present);
      } catch {
        const synced: Record<string, Status> = {};
        for (const student of roster) {
          synced[student.id] = (snapshotStatuses[student.id] ?? "Absent") as Status;
        }
        setStatuses(synced);
        setPresent(
          Object.fromEntries(roster.map((student) => [student.id, synced[student.id] === "Present"])),
        );
      }
      setConfirmOpen(false);
      toast.success("Attendance submitted successfully.");
    } catch (err) {
      // Retain the instructor's unsaved selections so they can retry.
      toast.error(err instanceof Error ? err.message : "Couldn't submit attendance.");
    } finally {
      setSubmitting(false);
    }
  };
  // Save is the only way a held session is created or counted.
  const requestSave = () => {
    if (!subject || submitting) return;
    const pending = roster.map((student) => ({ status: statuses[student.id] ?? "Absent" }));
    if (needsZeroPresentConfirm(pending)) {
      setConfirmOpen(true);
      return;
    }
    void submit();
  };
  const cancelClass = async () => {
    if (!subject || !dataset.userId || submitting) return;
    if (date > todayKey()) {
      toast.error("Cannot record a future date.");
      return;
    }
    setSubmitting(true);
    try {
      await withTimeout(
        cancelSession(supabase, { classId: subject.classId, date, instructorId: dataset.userId }),
        30_000,
        "Cancel class"
      );
      try {
        await logAudit(supabase, {
          userId: dataset.userId,
          action: "attendance.cancel",
          description: `Marked ${subject.code} on ${date} as No class / Cancelled.`,
        });
      } catch {
        /* audit is best-effort */
      }
      await refreshAcademyData();
      setStatuses({});
      setPresent({});
      setDirty(false);
      setDayCancelled(true);
      setCancelConfirmOpen(false);
      toast.success(`${date} marked as No class / Cancelled.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't cancel the class.");
    } finally {
      setSubmitting(false);
    }
  };
  const buildReport = async (scope: ReportScope) => {
    if (!subject || !dataset.userId || submitting) return;
    const scoped = sessionsForScope(classSessions, subject.classId, scope, date);
    const pending = scoped.filter((s) => !dataset.reportedIds.has(s.id));
    const targets = pending.length > 0 ? pending : scope === "today" ? scoped.filter((s) => s.attendance_date === date) : [];
    if (targets.length === 0) {
      toast.error("No attendance recorded yet.");
      setReportConfirm(null);
      return;
    }
    setSubmitting(true);
    try {
      const reported = await withTimeout(
        submitSessions(supabase, {
          sessionIds: targets.map((s) => s.id),
          actorId: dataset.userId,
          label: `${subject.code} — ${subject.name}`,
        }),
        60_000,
        "Attendance reporting"
      );
      // Notify admins only when something was newly reported (no duplicate
      // with the Take Attendance submit, which already notifies).
      if (reported.submitted > 0) {
        try {
          const rptKey = `${subject.classId}|${scope}|${date}`;
          const rptMsg = `Attendance was reported for ${subject.code} — ${subject.name}.`;
          const rptAdmin = getAdminUser();
          void deliverOrFallback(
            notifyRemoteAdmins(supabase as unknown as RpcClient, {
              title: "Attendance Recorded",
              message: rptMsg,
              type: "attendance",
            }),
            () =>
              notifyUser({
                userId: rptAdmin.id,
                type: "attendance",
                title: "Attendance Recorded",
                message: rptMsg,
                relatedEntityType: "attendance",
                relatedEntityId: rptKey,
                link: "/monitoring",
                dedupeKey: "admin-report:" + rptKey,
              }),
          );
        } catch {}
      }
      await refreshAcademyData();
      setReportConfirm(null);
      toast.success(
        scope === "today"
          ? date === todayKey()
            ? "Today's attendance reported."
            : `Attendance for ${date} reported.`
          : "All attendance reported.",
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't report attendance.");
    } finally {
      setSubmitting(false);
    }
  };
  return (
    <main className="animate-page p-5 sm:p-8">
      {!(step === 7 && subject) && <InstructorHero classCount={dataset.snapshot?.classes?.length ?? 0} snapshot={dataset.snapshot} />}
      {dataset.isLoading && (
        <div className="mt-8 rounded-2xl border border-indigo-100 bg-indigo-50/60 p-10 text-center">
          <div className="mx-auto h-10 w-10 animate-spin rounded-full border-4 border-indigo-200 border-t-[#3f51c5]" />
          <h2 className="mt-5 font-display text-lg font-bold text-[#343b88]">
            Loading your classes
          </h2>
          <p className="mt-2 text-xs text-[#77736d]">
            Fetching assigned loads and saved records.
          </p>
        </div>
      )}
      {dataset.error && (
        <div className="mt-8 rounded-2xl border border-rose-200 bg-white p-10 text-center">
          <p className="font-display text-lg font-bold text-[#1f2430]">
            Unable to load workspace data
          </p>
          <p className="mx-auto mt-2 max-w-md text-xs text-[#77736d]">{dataset.error.message}</p>
          <button
            onClick={() => dataset.retry()}
            className="mt-4 rounded-lg bg-[#3f51c5] px-4 py-2 text-xs font-bold text-white"
          >
            Retry
          </button>
        </div>
      )}
      {!dataset.isLoading && !dataset.error && !hasAssignedLoads && (
        <div className="mt-8 rounded-2xl border border-dashed border-[#d1d5db] bg-white p-10 text-center">
          <BookOpen className="mx-auto mb-3 text-[#d1cbc2]" size={28} />
          <p className="font-display text-lg font-bold text-[#1f2430]">
            No classes assigned to your account yet
          </p>
          <p className="mx-auto mt-2 max-w-md text-xs text-[#77736d]">
            An administrator must assign a class to you, or enter the
            assignment code from Subject Loads. Nothing is shown here until a
            real assignment exists.
          </p>
        </div>
      )}
      {screenLoading && (
        <div className="mt-8 rounded-2xl border border-indigo-100 bg-indigo-50/60 p-10 text-center">
          <div className="mx-auto h-10 w-10 animate-spin rounded-full border-4 border-indigo-200 border-t-[#3f51c5]" />
          <h2 className="mt-5 font-display text-lg font-bold text-[#343b88]">
            Loading attendance workspace
          </h2>
          <p className="mt-2 text-xs text-[#77736d]">
            Preparing your attendance selection.
          </p>
        </div>
      )}
      {step !== 7 && todaysLoads.length > 0 && (
        <section className="mt-6 rounded-2xl border border-[#e7e4de] bg-white p-4">
          <div className="flex items-center gap-2">
            <GlyphClipboard size={22} color="#1b1f3b" tint="#f2b632" />
            <h2 className="font-display text-sm font-extrabold text-[#1b1f3b]">Your classes today</h2>
            <span className="text-[11px] text-[#8c877f]">Tap one to open it right away</span>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {todaysLoads.map((l) => (
              <button key={l.id} onClick={() => openLoad(l)} className="group flex items-center gap-3 rounded-2xl border border-[#e7e4de] bg-[#faf9f6] px-3 py-2 text-left transition hover:-translate-y-0.5 hover:border-[#c9cde8] hover:bg-white">
                <span className="rounded-xl bg-[#1b1f3b] px-2 py-1 font-display text-[11px] font-bold tabular-nums text-white">{formatClock(l.startTime) || "—"}</span>
                <span>
                  <b className="block text-xs text-[#1b1f3b]">{l.subjectCode}</b>
                  <span className="block text-[11px] text-[#8c877f]">{l.yearLevel} · Set {l.set}{l.room ? ` · ${l.room}` : ""}</span>
                </span>
              </button>
            ))}
          </div>
        </section>
      )}
      <section
        className={
          screenLoading || step === 7
            ? "hidden"
            : "mt-6 rounded-xl border border-[#ebe7e1] bg-white p-5 shadow-card"
        }
      >
        <div className="grid gap-4 md:grid-cols-[1.3fr_1fr_1fr_1fr]">
          <label className="text-[13px] font-semibold text-[#3d3a35]">
            School year
            <select
              value={session}
              onChange={(event) => {
                setSession(event.target.value);
                setSubject(null);
                setStep(2);
              }}
              className="mt-2 w-full rounded-lg border border-[#e5ded5] bg-white p-3 text-xs font-semibold"
            >
              <option value="">Choose a school year</option>
              {sessionOptions.map((item) => (
                <option key={item}>{item}</option>
              ))}
            </select>
          </label>
          <label className="text-[13px] font-semibold text-[#3d3a35]">
            Semester
            <select
              value={semester}
              disabled={step < 2}
              onChange={(event) => {
                setSemester(event.target.value);
                setSubject(null);
                setStep(3);
              }}
              className="mt-2 w-full rounded-lg border border-[#e5ded5] bg-white p-3 text-xs font-semibold"
            >
              <option value="">Choose a semester</option>
              {semesterOptions.map((item) => (
                <option key={item}>{item}</option>
              ))}
            </select>
          </label>
          <label className="text-[13px] font-semibold text-[#3d3a35]">
            Year level
            <select
              value={year}
              disabled={step < 3}
              onChange={(event) => {
                setYear(event.target.value);
                setSet("");
                setSubject(null);
                setStep(4);
              }}
              className="mt-2 w-full rounded-lg border border-[#e5ded5] bg-white p-3 text-xs font-semibold"
            >
              <option value="">Choose a year level</option>
              {yearOptions.map((item) => (
                <option key={item}>{item}</option>
              ))}
            </select>
          </label>
          <label className="text-[13px] font-semibold text-[#3d3a35]">
            Set
            <select
              value={set}
              disabled={step < 4 || !year}
              onChange={(event) => {
                setSet(event.target.value);
                setSubject(null);
                setStep(5);
              }}
              className="mt-2 w-full rounded-lg border border-[#e5ded5] bg-white p-3 text-xs font-semibold disabled:bg-[#f5f2ed]"
            >
              <option value="">Choose a set</option>
              {setOptions.map((item) => (
                <option key={item}>{item}</option>
              ))}
            </select>
          </label>
        </div>
      </section>
      {step === 5 && year && set && (
        <section className="mt-5">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h2 className="font-display text-sm font-bold">
                Available subjects · {year} · Set {set}
              </h2>
              <p className="mt-1 text-xs text-[#8c877f]">
                CNs identify class groups and may be shared by multiple subject
                offerings.
              </p>
            </div>
            <span className="rounded-full bg-indigo-50 px-3 py-1 text-[10px] font-bold text-[#3f51c5]">
              {offerings.length} subjects
            </span>
          </div>
          {hasAssignedLoads && offerings.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#d1d5db] bg-white p-8 text-center text-sm text-[#8c877f] lg:col-span-2">
              No subjects assigned for this selection.
            </div>
          ) : null}
          <div className="grid gap-3 lg:grid-cols-2">
            {offerings.map((item) => (
              <button
                key={`${item.code}-${item.cn}-${item.set}`}
                onClick={() => selectSubject(item)}
                className={`rounded-xl border p-4 text-left transition hover:-translate-y-0.5 ${subject?.code === item.code && subject.cn === item.cn ? "border-[#3f51c5] bg-indigo-50/50" : "border-[#ebe7e1] bg-white"}`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <b className="font-display text-base text-[#3f51c5]">
                      {item.code}
                    </b>
                    <p className="mt-1 text-sm font-semibold text-[#292827]">
                      {item.name}
                    </p>
                  </div>
                  <span className="rounded-full bg-[#f3f0eb] px-2 py-1 text-[10px] font-bold">
                    {item.cn}
                  </span>
                </div>
                <p className="mt-3 text-xs text-[#77736d]">
                  Set {item.set} · {item.room} · {item.schedule}
                </p>
              </button>
            ))}
          </div>
        </section>
      )}
      {loading && (
        <div className="mt-8 rounded-2xl border border-indigo-100 bg-indigo-50/60 p-10 text-center">
          <div className="mx-auto h-10 w-10 animate-spin rounded-full border-4 border-indigo-200 border-t-[#3f51c5]" />
          <h2 className="mt-5 font-display text-lg font-bold text-[#343b88]">
            Preparing attendance workspace
          </h2>
          <p className="mt-2 text-xs text-[#77736d]">
            Loading the selected class roster and attendance history.
          </p>
        </div>
      )}
      {step === 7 && subject && (
        <section className="mt-6 overflow-hidden rounded-2xl border border-[#ebe7e1] bg-white shadow-card">
          <ClassHeader
            subject={subject}
            load={loads.find((l) => l.id === subject.classId) ?? null}
            term={[semester, session].filter(Boolean).join(", ")}
            section={[year, set ? `Set ${set}` : ""].filter(Boolean).join(", ")}
            students={roster.length}
            date={date}
            today={todayKey()}
            onDate={changeDate}
            onChangeClass={() => {
              setSubject(null);
              setSession("");
              setSemester("");
              setYear("");
              setSet("");
              setStep(1);
            }}
          />
          {tabLoading && (
            <div className="flex items-center justify-center gap-3 border-b border-[#f0ece7] bg-white p-8 text-xs text-[#77736d]">
              <div className="h-5 w-5 animate-spin rounded-full border-2 border-indigo-200 border-t-[#3f51c5]" />
              Loading attendance view...
            </div>
          )}
          <div
            className={`${action !== "attendance" || tabLoading ? "hidden" : ""} flex flex-wrap items-center justify-between gap-4 border-b border-[#f0ece7] px-5 py-4 sm:px-6`}
          >
            <div className="flex items-center gap-3">
              <span className="font-head text-[34px] font-extrabold leading-none tabular-nums text-[#1b1f3b]">{liveClassCount}</span>
              <span className="leading-tight">
                <span className="block text-sm font-semibold text-[#1b1f3b]">{liveClassCount === 1 ? "class held" : "classes held"}</span>
                <span className="block text-xs text-[#8c877f]">
                  {dayCancelled
                    ? "This date is marked as no class, so it isn't counted"
                    : liveClassCount !== historicalClassCount
                      ? `Includes ${date === todayKey() ? "today" : "this date"}, not saved yet`
                      : "Saved so far this term"}
                </span>
              </span>
              {dirty && !dayCancelled && <span className="ml-1 rounded-full bg-[#fff4e0] px-2.5 py-1 text-xs font-semibold text-[#9a6700]">Unsaved changes</span>}
            </div>
            <div className="flex flex-wrap gap-2">
              <button onClick={() => setCancelConfirmOpen(true)} disabled={submitting || dayCancelled} className="btn btn-secondary">
                <GlyphNoClass size={18} color="#57534e" tint="#c9c4ba" />
                Mark as no class
              </button>
              <button onClick={requestSave} disabled={submitting} className="btn btn-primary">
                <GlyphSave size={18} color="#ffffff" tint="#46b97a" />
                {submitting ? "Saving…" : "Save attendance"}
              </button>
            </div>
          </div>
          <div className={`${action !== "attendance" || tabLoading ? "hidden" : ""} flex flex-wrap items-center gap-2 border-b border-[#f0ece7] bg-[#fbfaf8] px-5 py-3 sm:px-6`}>
            <label className="flex h-10 min-w-[200px] flex-1 items-center gap-2 rounded-xl border border-[#e5ded5] bg-white px-3 text-sm sm:max-w-[300px]">
              <GlyphFind size={16} color="#8c877f" />
              <input value={rosterQuery} onChange={(e) => setRosterQuery(e.target.value)} placeholder="Find a student" className="w-full bg-transparent outline-none" aria-label="Find a student" />
            </label>
            <button onClick={() => markEveryone("Present")} disabled={dayCancelled} className="btn btn-secondary">
              <GlyphAllIn size={16} color="#1f7a45" /> Mark all present
            </button>
            <button onClick={clearMarks} disabled={dayCancelled} className="btn btn-quiet">
              <GlyphEraser size={16} color="#3f51c5" /> Clear marks
            </button>
          </div>
          <div
            className={`${action !== "attendance" || tabLoading ? "hidden" : ""} max-h-[560px] overflow-x-auto overflow-y-auto`}
          >
            <table className="w-full min-w-[780px] text-left text-xs">
              <thead>
                <tr className="bg-[#f5d5eb] text-[10px] uppercase tracking-wider text-[#5b4660]">
                  <th className="p-3">#</th>
                  <th>Student ID</th>
                  <th>Student name</th>
                  <th>Attended</th>
                  <th>Attendance %</th>
                  <th className="text-center">Present</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {roster.filter((st) => !rosterQuery.trim() || `${st.name} ${st.studentId}`.toLowerCase().includes(rosterQuery.trim().toLowerCase())).map((student, index) => {
                  const live = liveFor(student);
                  const percentage = live.rate === null ? 0 : live.rate;
                  return (
                    <tr
                      key={student.id}
                      onClick={() => {
                        const current = statuses[student.id];
                        toggleStudent(student.id, current !== "Present");
                      }}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          const current = statuses[student.id];
                          toggleStudent(student.id, current !== "Present");
                        }
                      }}
                      tabIndex={0}
                      role="button"
                      className={`cursor-pointer border-b border-white ${present[student.id] ? "bg-sky-300 hover:bg-sky-300" : "bg-[#efb6df] hover:bg-[#e9a7d5]"} focus:outline-none focus:ring-2 focus:ring-inset focus:ring-[#3f51c5]`}
                    >
                      <td className="p-3">{index + 1}</td>
                      <td>{student.studentId}</td>
                      <td className="font-semibold">{student.name}</td>
                      <td className="tabular-nums">
                        {live.attended} of {live.classes}
                      </td>
                      <td className="font-semibold tabular-nums">{live.rate === null ? "—" : `${percentage}%`}</td>
                      <td className="text-center">
                        <input
                          type="checkbox"
                          checked={Boolean(present[student.id])}
                          onClick={(event) => event.stopPropagation()}
                          onChange={(event) => toggleStudent(student.id, event.target.checked)}
                          aria-label={`Mark ${student.name} present`}
                          className="h-4 w-4 accent-[#3f51c5]"
                        />
                      </td>
                      <td>
                        <select
                          value={statuses[student.id] || ""}
                          onClick={(event) => event.stopPropagation()}
                          onChange={(event) =>
                            setStudentStatus(
                              student.id,
                              event.target.value as Status | "",
                            )
                          }
                          aria-label={`Status for ${student.name}`}
                          className="rounded-md border border-[#e5ded5] bg-white px-1 py-1 text-[10px] font-bold text-[#57534e] outline-none"
                        >
                          <option value="">—</option>
                          <option value="Late">Late</option>
                        </select>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {reportConfirm && (
        <div className="fixed inset-0 z-[80] grid place-items-center bg-[#111216]/60 p-5">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
            <h2 className="font-display text-lg font-bold">
              Report attendance?
            </h2>
            <p className="mt-3 text-sm leading-6 text-[#77736d]">
              Report{" "}
              {reportConfirm.scope === "today" ? (
                <>
                  attendance for <b>{subject?.code}</b> on <b>{date}</b>
                </>
              ) : (
                <>
                  all recorded attendance for <b>{subject?.code}</b> (
                  {allSessionDates.length} sessions)
                </>
              )}{" "}
              to Admin. Your saved attendance records are kept.
            </p>
            <div className="mt-6 flex justify-end gap-2">
              <button
                onClick={() => setReportConfirm(null)}
                className="rounded-lg border border-[#e5ded5] px-4 py-2.5 text-xs font-bold"
              >
                Cancel
              </button>
              <button
                onClick={() => buildReport(reportConfirm.scope)}
                className="rounded-lg bg-[#3f51c5] px-4 py-2.5 text-xs font-bold text-white"
              >
                Confirm Report
              </button>
            </div>
          </div>
        </div>
      )}
      {confirmOpen && (
        <div className="fixed inset-0 z-[80] grid place-items-center bg-[#111216]/60 p-5">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
            <h2 className="font-display text-lg font-bold">
              Save with everyone absent?
            </h2>
            <p className="mt-3 text-sm leading-6 text-[#77736d]">
              No student is marked present. Save this class as held with everyone absent?
            </p>
            <div className="mt-6 flex justify-end gap-2">
              <button
                onClick={() => setConfirmOpen(false)}
                disabled={submitting}
                className="rounded-lg border border-[#e5ded5] px-4 py-2.5 text-xs font-bold disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                onClick={submit}
                disabled={submitting}
                className="rounded-lg bg-[#3f51c5] px-4 py-2.5 text-xs font-bold text-white disabled:opacity-50"
              >
                {submitting ? "Saving…" : "Confirm"}
              </button>
            </div>
          </div>
        </div>
      )}
      {cancelConfirmOpen && (
        <div className="fixed inset-0 z-[80] grid place-items-center bg-[#111216]/60 p-5">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
            <h2 className="font-display text-lg font-bold">
              Mark as No class / Cancelled?
            </h2>
            <p className="mt-3 text-sm leading-6 text-[#77736d]">
              <b>{subject?.code}</b>, {subject?.cn}, Set {set}, {date} will be recorded as not held.
              Any marks saved for this date are removed. It is not counted in Total classes,
              attendance %, or reports.
            </p>
            <div className="mt-6 flex justify-end gap-2">
              <button
                onClick={() => setCancelConfirmOpen(false)}
                disabled={submitting}
                className="rounded-lg border border-[#e5ded5] px-4 py-2.5 text-xs font-bold disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                onClick={cancelClass}
                disabled={submitting}
                className="rounded-lg bg-[#3f51c5] px-4 py-2.5 text-xs font-bold text-white disabled:opacity-50"
              >
                {submitting ? "Saving…" : "Confirm"}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}

function SubjectLoadsPage({ query }: { query: string }) {
  const dataset = useInstructorDataset();
  useEffect(() => {
    const handler = () => dataset.invalidate();
    window.addEventListener(classOfferingsUpdatedEvent, handler);
    window.addEventListener("storage", handler);
    return () => {
      window.removeEventListener(classOfferingsUpdatedEvent, handler);
      window.removeEventListener("storage", handler);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const redeem = async (code: string): Promise<{ ok: boolean; message: string }> => {
    if (!dataset.userId) return { ok: false, message: "Your session is missing its account reference. Please sign in again." };
    const name = dataset.instructorName || "Instructor";
    try {
      const result = await connectInstructorWithAssignmentCode(code, dataset.userId, name);
      if (!result.ok) return result;
      try {
        await logAudit(supabase, {
          userId: dataset.userId,
          action: "class.connect",
          description: `${name} added a class with class code ${code}.`,
        });
      } catch {
        /* audit is best-effort */
      }
      dataset.invalidate();
      toast.success(result.classOffering ? `${result.classOffering.subjectCode} added to your classes` : "Class added to your classes");
      return { ok: true, message: result.message };
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : "Couldn't add the class." };
    }
  };
  if (dataset.isLoading) return <InstructorLoadingPanel label="subject loads" />;
  if (dataset.error) return <InstructorErrorPanel error={dataset.error} onRetry={dataset.retry} />;
  return (
    <SubjectLoads
      loads={dataset.loads}
      rosterOf={(id) => dataset.rosterOf(id).map((s) => ({ id: s.id, studentId: s.studentId, studentName: s.studentName }))}
      query={query}
      onRedeem={redeem}
    />
  );
}

export { InstructorAttendancePage };

export default function InstructorWorkspace() {
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  // Slim menu and appearance apply at once when changed in Settings.
  const [sidebarCollapsed, setSidebarCollapsed] = usePref<boolean>(instructorSidebarCollapsedKey, true, (v) => v !== false);
  const toggleInstructorSidebar = () => setSidebarCollapsed(!sidebarCollapsed);
  const { user: themeUser } = useAuth();
  const theme = useWorkspaceTheme(themeUser?.id);
  const darkMode = theme.dark;
  const setDarkMode = (on: boolean) => theme.setChoice(on ? "dark" : "light");
  const [query, setQuery] = useState("");
  const dataset = useInstructorDataset();
  const pendingToday = useMemo(
    () => (dataset.snapshot ? findPendingToday(dataset.snapshot, new Date()) : []),
    // Recompute when data refreshes or the route changes; cheap and pure.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dataset.snapshot, location.pathname],
  );
  const { profile: rootAuthProfile, user: rootAuthUser } = useAuth();
  // Keep the local display profile honest: overwrite any legacy invented
  // identity with the genuine authenticated account exactly once it loads.
  useEffect(() => {
    const changed = syncLocalIdentityFromAuth("instructor", {
      name: rootAuthProfile?.full_name,
      email: rootAuthProfile?.email || rootAuthUser?.email,
      photo: rootAuthProfile?.avatar_url,
    });
    if (changed) window.dispatchEvent(new Event(instructorProfileUpdatedEvent));
  }, [rootAuthProfile?.full_name, rootAuthProfile?.email, rootAuthUser?.email, rootAuthProfile?.avatar_url]);
  const weekday = useMemo(() => new Date().toLocaleDateString("en-US", { weekday: "long" }), []);
  const classes: ClassItem[] = useMemo(
    () =>
      dataset.loads.map((c) => {
        const sessions = dataset.sessionsOf(c.id);
        // Saving attendance sends it to the admin automatically.
        const status = sessions.length > 0 ? "Submitted" : "Not started";
        const time = c.startTime || c.endTime ? timeRange(c.startTime, c.endTime) : "";
        return {
          id: c.id,
          code: c.subjectCode,
          title: c.subjectName,
          schedule: c.day ? `${c.day}${time ? `, ${time}` : ""}` : time || "—",
          section: c.set ? `Set ${c.set}` : "—",
          room: c.room || "—",
          day: c.day,
          instructor: c.instructorName ?? dataset.instructorName ?? "—",
          students: dataset.rosterOf(c.id).map((s) => ({
            id: s.id,
            studentId: s.studentId,
            name: s.studentName,
            uuid: s.uuid,
          })),
          status,
        };
      }),
    [dataset],
  );
  const [activeClass, setActiveClass] = useState<ClassItem | null>(null);
  const [message, setMessage] = useState("");
  const [isInboxOpen, setIsInboxOpen] = useState(false);
  const [inboxMessageId, setInboxMessageId] = useState(null);
  const openInbox = (messageId) => {
    setInboxMessageId(messageId ?? null);
    setIsInboxOpen(true);
  };
  const closeInbox = () => {
    setIsInboxOpen(false);
    setInboxMessageId(null);
  };
  const filteredClasses = classes.filter((item) =>
    `${item.code} ${item.title} ${item.schedule} ${item.section} ${item.room} ${item.instructor}`
      .toLowerCase()
      .includes(query.toLowerCase()),
  );
  const submit = async (session: Session, _records: AttendanceRecord[]) => {
    setActiveClass(null);
    if (!session.id) return;
    try {
      await logAudit(supabase, {
        userId: dataset.userId,
        action: "attendance.submit",
        description: `Submitted attendance for ${session.course} - ${session.section}.`,
      });
    } catch {
      /* audit is best-effort */
    }
    // Saving no longer sends notifications: the toast confirms it, and admins are told when the report is sent.
    await refreshAcademyData();
    setMessage("Attendance submitted successfully.");
  };
  return (
    <div
      className={`pro-skin flex min-h-screen bg-[#faf8f4]${darkMode ? " app-dark" : ""}`}
    >
      <InstructorSidebar
        open={menuOpen}
        close={() => setMenuOpen(false)}
        collapsed={sidebarCollapsed}
        toggleCollapse={toggleInstructorSidebar}
      />
      <div className="min-w-0 flex-1">
        <InstructorTopbar
          openMenu={() => setMenuOpen(true)}
          query={query}
          setQuery={setQuery}
          darkMode={darkMode}
          setDarkMode={setDarkMode}
          onInboxOpen={openInbox}
          inboxOpen={isInboxOpen}
        />
        {!dataset.isLoading && !dataset.error && dataset.snapshot && <TodayReminder items={pendingToday} />}
        {dataset.isLoading ? (
          <InstructorLoadingPanel label="your classes" />
        ) : dataset.error ? (
          <InstructorErrorPanel error={dataset.error} onRetry={dataset.retry} />
        ) : location.pathname === "/instructor/attendance" ? (
          <InstructorAttendancePage />
        ) : location.pathname === "/instructor/loads" ? (
          <SubjectLoadsPage query={query} />
        ) : location.pathname === "/instructor/evaluation" ? (
          <main className="px-4 py-6 sm:px-8 sm:py-8">
            <div className="mx-auto max-w-3xl">
              <h1 className="font-display text-[26px] font-extrabold leading-tight tracking-tight text-[#1b1f3b] sm:text-[30px]">Evaluate the system</h1>
              <div className="mt-4 rounded-2xl bg-white p-5 ring-1 ring-[#e8e4dd]">
                <EvaluationForm />
              </div>
            </div>
          </main>
        ) : location.pathname === "/instructor/settings" ? (
          <SettingsCenter role="instructor" legacyKey={instructorProfileKey} legacyEvent={instructorProfileUpdatedEvent} sidebarKey={instructorSidebarCollapsedKey} />
        ) : location.pathname === "/instructor/people" ? (
          <PeoplePage />
        ) : location.pathname === "/instructor/history" ||
          location.pathname === "/instructor/profile" ? (
          <HistoryPage query={query} />
        ) : null
        }
        {activeClass && (
          <AttendanceSession item={activeClass} onDone={submit} />
        )}
      </div>
      {isInboxOpen && (
        <FloatingInbox
          user={getCurrentInstructorUser()}
          initialMessageId={inboxMessageId}
          onClose={closeInbox}
        />
      )}
    </div>
  );
}
