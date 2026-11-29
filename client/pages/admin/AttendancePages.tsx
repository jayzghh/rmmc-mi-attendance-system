import { Fragment, useEffect, useMemo, useState } from "react";
import GlyphHeader from "@/components/GlyphHeader";
import { GlyphPulse } from "@/components/glyphs";
import { buildCalendar, termProgress, type TermProgress } from "@/lib/class-calendar";
import { useClosedOn } from "@/lib/school-calendar";
import { AnimatePresence, MotionConfig, motion } from "framer-motion";
import { ArrowLeft, CaretRight, UserCircleDashed } from "@phosphor-icons/react";
import { RegisterStrip, Stamp, type StampTone } from "@/components/academy/register";
import { Avatar } from "@/components/profile/ProfileView";
import { usePeople } from "@/lib/usePeople";
import { buildClassReport, formatShort, gradingWindows, spanLabel, TERM_LABEL, TERMS, toKey, weekdayShort, type ReportPeriod } from "@/lib/attendance-report";
import Segmented from "@/components/academy/Segmented";
import { createPortal } from "react-dom";
import { ChevronDown, Download, Search, X } from "@/components/icons";
import { EmptyState, SubjectMark, hueFor } from "@/components/academy/ui";
import { cnLabel, formatClock } from "@/lib/time-format";
import {
  HEALTH_TEXT,
  downloadCsv,
  monitorClasses,
  summarizeSessions,
  toCsv,
  type ClassHealth,
  type ClassMonitor,
  type SessionSummary,
} from "@/lib/attendance-overview";
import { normalizeStatus, type AcademySnapshot, type DirectoryEntry } from "@/lib/academic";

type Common = {
  snapshot: AcademySnapshot;
  directory: Map<string, DirectoryEntry>;
  today: string;
  threshold: number;
};

const STATUS_STYLE: Record<string, { bg: string; fg: string }> = {
  Present: { bg: "#e9f4ed", fg: "#2f7d4f" },
  Late: { bg: "#f8f1e3", fg: "#8a5d12" },
  Absent: { bg: "#f9ece8", fg: "#9a4532" },
  Excused: { bg: "#edf1f5", fg: "#4a5f7a" },
};

const HEALTH_STYLE: Record<ClassHealth, { bg: string; fg: string }> = {
  waiting_submit: { bg: "#f8f1e3", fg: "#8a5d12" },
  not_started: { bg: "#f1efeb", fg: "#5f5b55" },
  no_instructor: { bg: "#f9ece8", fg: "#9a4532" },
  up_to_date: { bg: "#e9f4ed", fg: "#2f7d4f" },
};

export function rateTone(rate: number | null, threshold: number): string {
  if (rate === null) return "#a19c94";
  if (rate >= threshold) return "#2f7d4f";
  if (rate >= 60) return "#8a5d12";
  return "#9a4532";
}

function prettyDate(iso: string, withWeekday = true): string {
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, { weekday: withWeekday ? "short" : undefined, month: "short", day: "numeric", year: "numeric" });
}

function Pill({ text, bg, fg }: { text: string; bg: string; fg: string }) {
  return <span className="inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-bold" style={{ background: bg, color: fg }}>{text}</span>;
}

function TallyChips({ tally }: { tally: SessionSummary["tally"] }) {
  return (
    <span className="inline-flex gap-1.5 text-[11px] font-bold tabular-nums">
      <span style={{ color: STATUS_STYLE.Present.fg }} title="Present">{tally.present} present</span>
      <span className="text-[#d1cbc2]">/</span>
      <span style={{ color: STATUS_STYLE.Late.fg }} title="Late">{tally.late} late</span>
      <span className="text-[#d1cbc2]">/</span>
      <span style={{ color: STATUS_STYLE.Absent.fg }} title="Absent">{tally.absent} absent</span>
    </span>
  );
}

function PageTitle({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <h1 className="font-display text-[26px] font-extrabold leading-tight tracking-tight text-[#1b1f3b] sm:text-[30px]">{title}</h1>
      {children && <p className="mt-1 max-w-2xl text-sm text-[#77736d]">{children}</p>}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Monitoring: which classes need attention?                          */
/* ------------------------------------------------------------------ */

type MonitorFilter = "attention" | "all";
type TermStatus = "missed" | "none" | "noinstructor" | "ok";

const STATUS_ORDER: Record<TermStatus, number> = { missed: 0, none: 1, noinstructor: 2, ok: 3 };
const STAMP_TONE: Record<TermStatus, StampTone> = { missed: "missed", none: "off", noinstructor: "wait", ok: "taken" };

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : /(s|sh|ch|x)$/.test(word) ? "es" : "s"}`;
const NO_INSTRUCTOR = "__none__";
type PhotoPerson = { full_name: string | null; username: string | null; email: string | null; avatar_url: string | null };
const stand = (name: string): PhotoPerson => ({ full_name: name, username: null, email: null, avatar_url: null });

function statusWords(status: TermStatus, missed: number): string {
  if (status === "missed") return plural(missed, "missed day");
  if (status === "none") return "Not started";
  if (status === "noinstructor") return "No instructor";
  return "Up to date";
}

function listDates(dates: string[], max = 4): string {
  const words = dates.slice(-max).map((d) => `${weekdayShort(d)} ${formatShort(d)}`);
  const more = dates.length - words.length;
  if (more > 0) return `${words.join(", ")} and ${more} earlier`;
  return words.length > 1 ? `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}` : words[0] ?? "";
}

/* ------------------------------------------------------------------ */
/* Today: the day's classes on a rail, with a "now" line.              */
/* ------------------------------------------------------------------ */

function TodayAgenda({ snapshot, photo, onOpen }: { snapshot: AcademySnapshot; photo: (id: string | null, name: string) => PhotoPerson; onOpen: (classId: string) => void }) {
  const [now, setNow] = useState(() => new Date());
  const [showAll, setShowAll] = useState(false);
  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(t);
  }, []);
  const closedOn = useClosedOn();
  const today = toKey(now);
  const rows = useMemo(() => buildCalendar(snapshot, [today], now, closedOn), [snapshot, today, now, closedOn]);
  const classes = useMemo(() => new Map(snapshot.classes.map((c) => [c.id, c])), [snapshot]);
  const toMin = (t: string) => {
    const m = /^(\d{1,2}):(\d{2})/.exec(t);
    return m ? Number(m[1]) * 60 + Number(m[2]) : null;
  };
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const list = rows
    .filter((r) => r.cells[0].state !== "none" && r.cells[0].state !== "before")
    .map((r) => ({ r, cell: r.cells[0], start: classes.get(r.classId)?.start_time ?? "", end: classes.get(r.classId)?.end_time ?? "" }))
    .sort((a, b) => a.start.localeCompare(b.start));
  const LIMIT = 6;
  const shown = showAll ? list : list.slice(0, LIMIT);
  const nowAt = shown.findIndex((x) => (toMin(x.start) ?? 0) > nowMin);
  const line = (x: (typeof list)[number]): { text: string; tone: string } => {
    const marks = x.cell.present + x.cell.late + x.cell.absent;
    switch (x.cell.state) {
      case "taken":
        return { text: marks ? `Taken, ${x.cell.present + x.cell.late} of ${marks} present` : "Taken", tone: "var(--reg-taken)" };
      case "extra":
        return { text: "Extra class, taken", tone: "var(--reg-extra)" };
      case "noclass":
        return { text: "No class today", tone: "var(--reg-off)" };
      case "pending":
        return { text: "Started, no attendance yet", tone: "var(--reg-wait)" };
      case "missed":
        return { text: "Ended with no attendance", tone: "var(--reg-missed)" };
      default: {
        const m = toMin(x.start);
        const until = m === null ? null : m - nowMin;
        return { text: until !== null && until >= 0 && until <= 90 ? `Starts in ${until} min` : "Later today", tone: "var(--reg-muted)" };
      }
    }
  };
  const NowLine = () => (
    <li className="reg-now pl-[96px]" aria-label={`Now, ${formatClock(`${now.getHours()}:${String(now.getMinutes()).padStart(2, "0")}`)}`}>
      <span className="reg-now-dot" aria-hidden />
      Now, {formatClock(`${now.getHours()}:${String(now.getMinutes()).padStart(2, "0")}`)}
    </li>
  );

  return (
    <section aria-label="Today" className="reg-sheet p-5 sm:p-6 lg:sticky lg:top-24">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold reg-muted">Today</p>
          <h2 className="font-head text-[22px] font-extrabold leading-tight reg-ink">{now.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}</h2>
        </div>
        <span className="mt-1 whitespace-nowrap text-sm reg-muted">{list.length === 0 ? "No classes" : plural(list.length, "class")}</span>
      </div>
      {list.length === 0 ? (
        <p className="mt-5 text-sm leading-6 reg-muted">No class meets today. The rail fills in on days with classes.</p>
      ) : (
        <>
          <ol className="reg-rail mt-4">
            {shown.map((x, i) => {
              const l = line(x);
              const state = x.cell.state === "none" ? "upcoming" : x.cell.state;
              return (
                <Fragment key={x.r.classId}>
                  {i === nowAt && <NowLine />}
                  <motion.li initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.25, delay: Math.min(i, 8) * 0.04 }}>
                    <button onClick={() => onOpen(x.r.classId)} className="grid w-full grid-cols-[68px_24px_minmax(0,1fr)] items-start rounded-2xl py-2.5 text-left transition hover:bg-[#f4f2ee]">
                      <span className="pr-2 pt-0.5 text-right leading-tight">
                        <b className="font-head block whitespace-nowrap text-[15px] tabular-nums reg-ink">{x.start ? formatClock(x.start).replace(/ (AM|PM)$/, "") : "–"}</b>
                        <span className="block text-[11px] reg-muted">{x.start ? formatClock(x.start).slice(-2) : ""}</span>
                      </span>
                      <span className="flex justify-center pt-1.5"><span className={`reg-node is-${state}`} aria-hidden /></span>
                      <span className="min-w-0 pl-2 pr-1">
                        <b className="block truncate text-[15px] reg-ink">{x.r.subjectCode} <span className="font-medium reg-ink-2">{x.r.section}</span></b>
                        <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs reg-muted">
                          {x.r.instructorName ? <Avatar person={photo(x.r.instructorId, x.r.instructorName)} size={18} /> : null}
                          <span className="truncate">{x.r.instructorName || "No instructor"}{x.end ? `, until ${formatClock(x.end)}` : ""}</span>
                        </span>
                        <span className="mt-1 block text-[13px] font-semibold" style={{ color: l.tone }}>{l.text}</span>
                      </span>
                    </button>
                  </motion.li>
                </Fragment>
              );
            })}
            {nowAt === -1 && !(list.length > LIMIT && !showAll) && <NowLine />}
          </ol>
          {list.length > LIMIT && (
            <button onClick={() => setShowAll((v) => !v)} className="btn btn-quiet btn-sm mt-2 w-full">
              {showAll ? "Show fewer" : `Show all ${list.length} classes`}
            </button>
          )}
        </>
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* The term: one folder per instructor, one record per class.          */
/* ------------------------------------------------------------------ */

type InstructorGroup = { key: string; id: string | null; name: string; classes: ClassMonitor[]; students: number };

export function MonitoringView({ snapshot, directory, today, threshold }: Common) {
  const rows = useMemo(() => monitorClasses(snapshot, directory, today), [snapshot, directory, today]);
  const sessions = useMemo(() => summarizeSessions(snapshot, directory, today), [snapshot, directory, today]);
  const closedOn = useClosedOn();
  const progress = useMemo(() => termProgress(snapshot, new Date(), closedOn), [snapshot, closedOn]);
  const people = usePeople();
  const peopleById = useMemo(() => new Map((people.data ?? []).map((p) => [p.id, p])), [people.data]);
  const photo = (id: string | null, name: string): PhotoPerson => (id ? peopleById.get(id) ?? stand(name) : stand(name));
  const [filter, setFilter] = useState<MonitorFilter>("attention");
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [who, setWho] = useState<string | null>(null);

  const statusOf = (r: ClassMonitor): TermStatus => {
    const t = progress.get(r.classId);
    if (!r.instructorName) return "noinstructor";
    if (t && t.missed > 0) return "missed";
    if (!t || t.taken === 0) return "none";
    return "ok";
  };
  const attention = rows.filter((r) => statusOf(r) !== "ok").length;

  const q = query.trim().toLowerCase();
  const matches = (r: ClassMonitor) => !q || [r.subjectCode, r.subjectName, r.cn, r.section, r.instructorName ?? ""].join(" ").toLowerCase().includes(q);
  const groups = useMemo<InstructorGroup[]>(() => {
    const m = new Map<string, InstructorGroup>();
    for (const r of rows) {
      const key = r.instructorId && r.instructorName ? r.instructorId : NO_INSTRUCTOR;
      const g = m.get(key) ?? { key, id: key === NO_INSTRUCTOR ? null : key, name: key === NO_INSTRUCTOR ? "Classes with no instructor" : r.instructorName ?? "Instructor", classes: [], students: 0 };
      g.classes.push(r);
      g.students += r.enrolled;
      m.set(key, g);
    }
    for (const g of m.values()) g.classes.sort((a, b) => STATUS_ORDER[statusOf(a)] - STATUS_ORDER[statusOf(b)] || a.subjectCode.localeCompare(b.subjectCode) || a.section.localeCompare(b.section));
    // Alphabetical, never ranked; classes without an instructor come last.
    return [...m.values()].sort((a, b) => (a.key === NO_INSTRUCTOR ? 1 : b.key === NO_INSTRUCTOR ? -1 : a.name.localeCompare(b.name)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, progress]);
  const visibleGroups = groups
    .map((g) => ({ g, list: g.classes.filter((r) => matches(r) && (filter === "all" || statusOf(r) !== "ok")) }))
    .filter((x) => x.list.length > 0 || (q && x.g.name.toLowerCase().includes(q)));
  const chosen = who ? groups.find((g) => g.key === who) ?? null : null;
  const open = openId ? rows.find((r) => r.classId === openId) ?? null : null;

  return (
    <MotionConfig reducedMotion="user">
      <main className="px-4 py-6 sm:px-8 sm:py-8">
        <div className="mx-auto max-w-6xl">
          <GlyphHeader glyph={GlyphPulse} accent="#46b97a" title="Attendance monitoring">
            Today's classes, and every class's record this term. Attendance shows up here the moment an instructor saves it.
          </GlyphHeader>

          <div className="mt-8 grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_340px]">
            <div className="order-2 min-w-0 lg:order-1">
              <AnimatePresence mode="wait" initial={false}>
                {!chosen ? (
                  <motion.section key="folders" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.2 }}>
                    <h2 className="font-head text-[26px] font-extrabold leading-tight reg-ink">This term</h2>
                    <p className="mt-1 max-w-xl text-[15px] leading-relaxed reg-ink-2">
                      One folder per instructor. Each square is a class day: filled when attendance was taken, struck through when it was missed.
                    </p>
                    <div className="mt-5 flex flex-wrap items-center gap-2">
                      <Segmented<MonitorFilter>
                        label="Show"
                        value={filter}
                        onChange={setFilter}
                        options={[
                          ["attention", `Needs a look (${attention})`],
                          ["all", `Everyone (${groups.filter((g) => g.key !== NO_INSTRUCTOR).length})`],
                        ]}
                      />
                      <label className="flex h-10 min-w-[200px] flex-1 items-center gap-2 rounded-xl border border-[#e4e0d9] bg-white px-3 text-[#a19c94] focus-within:border-[#3f51c5]">
                        <Search size={15} />
                        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find an instructor, subject or CN" className="w-full bg-transparent text-sm text-[#1b1f3b] outline-none placeholder:text-[#b3aea6]" />
                      </label>
                    </div>
                    <div className="mt-2">
                      {rows.length === 0 ? (
                        <div className="mt-4"><EmptyState title="Nothing to watch yet" body="Create classes and assign instructors under Classes / Subjects first." /></div>
                      ) : visibleGroups.length === 0 ? (
                        <div className="mt-4">
                          <EmptyState
                            title={filter === "attention" && !q ? "Nothing needs a look" : "Nothing matches"}
                            body={filter === "attention" && !q ? "Every class has an instructor and no missed class days." : "Try another name, subject or CN."}
                          />
                        </div>
                      ) : (
                        <ul className="mt-3 grid gap-x-5 gap-y-3 sm:grid-cols-2">
                          {visibleGroups.map(({ g, list }, i) => (
                            <InstructorFolder key={g.key} index={i} group={g} list={list} person={photo(g.id, g.name)} statusOf={statusOf} progress={progress} onOpen={() => setWho(g.key)} />
                          ))}
                        </ul>
                      )}
                    </div>
                  </motion.section>
                ) : (
                  <motion.section key={chosen.key} initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -12 }} transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}>
                    <button onClick={() => setWho(null)} className="btn btn-quiet btn-sm -ml-2"><ArrowLeft size={15} weight="bold" /> All instructors</button>
                    <div className="mt-3 flex flex-wrap items-center gap-4">
                      {chosen.id ? (
                        <Avatar person={photo(chosen.id, chosen.name)} size={64} />
                      ) : (
                        <span className="grid h-16 w-16 shrink-0 place-items-center rounded-full reg-well reg-muted"><UserCircleDashed size={30} weight="duotone" /></span>
                      )}
                      <div className="min-w-0">
                        <h2 className="font-head text-[28px] font-extrabold leading-tight reg-ink">{chosen.name}</h2>
                        <p className="text-[15px] reg-ink-2">{plural(chosen.classes.length, "class")}, {plural(chosen.students, "student")} this term</p>
                      </div>
                    </div>
                    <ul className="mt-6 space-y-4">
                      {chosen.classes.map((r, i) => (
                        <RecordCard key={r.classId} index={i} row={r} status={statusOf(r)} progress={progress.get(r.classId)} onOpen={() => setOpenId(r.classId)} />
                      ))}
                    </ul>
                  </motion.section>
                )}
              </AnimatePresence>
            </div>

            <div className="order-1 lg:order-2">
              <TodayAgenda snapshot={snapshot} photo={photo} onOpen={(id) => setOpenId(id)} />
            </div>
          </div>
        </div>
        {open && (
          <ClassSessionsPanel
            row={open}
            person={open.instructorName ? photo(open.instructorId, open.instructorName) : null}
            sessions={sessions.filter((s) => s.classId === open.classId)}
            snapshot={snapshot}
            threshold={threshold}
            missedDates={progress.get(open.classId)?.missedDates ?? []}
            onClose={() => setOpenId(null)}
          />
        )}
      </main>
    </MotionConfig>
  );
}

function InstructorFolder({
  index,
  group,
  list,
  person,
  statusOf,
  progress,
  onOpen,
}: {
  index: number;
  group: InstructorGroup;
  list: ClassMonitor[];
  person: PhotoPerson;
  statusOf: (r: ClassMonitor) => TermStatus;
  progress: Map<string, TermProgress>;
  onOpen: () => void;
}) {
  const none = group.key === NO_INSTRUCTOR;
  const missedClasses = group.classes.filter((r) => statusOf(r) === "missed").length;
  const notStarted = group.classes.filter((r) => statusOf(r) === "none").length;
  const tab = none
    ? { text: "Needs an instructor", color: "var(--reg-wait)" }
    : missedClasses
      ? { text: `${plural(missedClasses, "class")} with missed days`, color: "var(--reg-missed)" }
      : notStarted
        ? { text: `${plural(notStarted, "class")} not started`, color: "var(--reg-off)" }
        : { text: "Up to date", color: "var(--reg-taken)" };
  const rows = (list.length ? list : group.classes).slice(0, 4);
  const more = (list.length ? list : group.classes).length - rows.length;
  return (
    <motion.li initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28, delay: Math.min(index, 9) * 0.04 }}>
      <button onClick={onOpen} className="reg-folder group">
        <span className="reg-folder-tab" style={{ color: tab.color }}>
          <span className="truncate">{tab.text}</span>
        </span>
        <span className="reg-folder-body px-5 pb-4 pt-4">
          <span className="flex items-center gap-3.5">
            {none ? (
              <span className="grid h-[52px] w-[52px] shrink-0 place-items-center rounded-full reg-well reg-muted"><UserCircleDashed size={28} weight="duotone" /></span>
            ) : (
              <Avatar person={person} size={52} />
            )}
            <span className="min-w-0 flex-1">
              <strong className="font-head block truncate text-lg font-bold leading-tight reg-ink">{group.name}</strong>
              <span className="block text-[13px] reg-muted">{plural(group.classes.length, "class")}, {plural(group.students, "student")}</span>
            </span>
            <CaretRight size={18} weight="bold" className="shrink-0 reg-muted transition group-hover:translate-x-1" />
          </span>
          <span className="mt-4 block space-y-2 border-t pt-3.5 reg-rule">
            {rows.map((r) => (
              <span key={r.classId} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
                <span className="min-w-0 truncate text-[13px]">
                  <b style={{ color: hueFor(r.subjectCode).ink }}>{r.subjectCode || "No code"}</b>{" "}
                  <span className="reg-muted">{r.section.replace(/ Year/, "").replace(/Set /, "") || cnLabel(r.cn)}</span>
                </span>
                <RegisterStrip days={progress.get(r.classId)?.days ?? []} limit={9} size={11} gap={3} />
              </span>
            ))}
            {more > 0 && <span className="block text-xs reg-muted">and {plural(more, "more class")}</span>}
          </span>
        </span>
      </button>
    </motion.li>
  );
}

function RecordCard({ index, row: r, status, progress: t, onOpen }: { index: number; row: ClassMonitor; status: TermStatus; progress?: TermProgress; onOpen: () => void }) {
  const hue = hueFor(r.subjectCode);
  // Today's class counts only once it is over (it may still be running).
  const due = (t?.due ?? 0) - (t?.waitingToday ? 1 : 0);
  const taken = due - (t?.missed ?? 0);
  return (
    <motion.li initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25, delay: Math.min(index, 9) * 0.04 }}>
      <button
        onClick={onOpen}
        className="reg-sheet block w-full p-5 text-left transition hover:-translate-y-0.5 sm:p-6"
        style={{ boxShadow: `inset 5px 0 0 ${hue.ink}, inset 0 0 0 1px var(--reg-edge)` }}
      >
        <span className="flex items-start justify-between gap-4 pl-1">
          <span className="min-w-0">
            <span className="font-head block text-lg font-bold leading-snug reg-ink">
              <span style={{ color: hue.ink }}>{r.subjectCode}</span> {r.subjectName}
            </span>
            <span className="mt-0.5 block text-[13px] reg-muted">{[cnLabel(r.cn) || "No CN", r.section || "No year level or set", plural(r.enrolled, "student")].join(", ")}</span>
          </span>
          <Stamp tone={STAMP_TONE[status]} className="mt-1 shrink-0">{statusWords(status, t?.missed ?? 0)}</Stamp>
        </span>
        <span className="mt-5 grid items-start gap-x-6 gap-y-3 pl-1 sm:grid-cols-[132px_minmax(0,1fr)]">
          <span className="block">
            <span className="font-head block text-[34px] font-extrabold leading-none tabular-nums reg-ink">
              {Math.max(0, taken)}<span className="text-xl font-bold reg-muted"> of {Math.max(0, due)}</span>
            </span>
            <span className="mt-1 block text-xs reg-muted">class days taken</span>
          </span>
          <span className="block min-w-0">
            <RegisterStrip days={t?.days ?? []} size={15} gap={4} wrap />
            <span className="mt-2.5 block text-[13px] leading-relaxed reg-ink-2">
              {t?.missedDates.length ? <>Missed on <b style={{ color: "var(--reg-missed)" }}>{listDates(t.missedDates)}</b>. </> : null}
              {t?.lastTaken ? <>Last taken {weekdayShort(t.lastTaken)} {formatShort(t.lastTaken)}.</> : status === "noinstructor" ? "Assign an instructor so attendance can be taken." : "No attendance taken yet."}
            </span>
          </span>
        </span>
      </button>
    </motion.li>
  );
}

function SessionStudents({ snapshot, session }: { snapshot: AcademySnapshot; session: SessionSummary }) {
  const roster = snapshot.rosters.get(session.classId) ?? [];
  const statusByStudent = new Map(snapshot.records.filter((r) => r.session_id === session.sessionId).map((r) => [r.student_id, normalizeStatus(r.status)]));
  const list = [...roster].sort((a, b) => a.full_name.localeCompare(b.full_name));
  if (list.length === 0) return <p className="px-1 py-2 text-xs text-[#8c877f]">No students enrolled.</p>;
  return (
    <ol className="mt-1">
      {list.map((s) => {
        const status = statusByStudent.get(s.id);
        const style = status ? STATUS_STYLE[status] : { bg: "#f1efeb", fg: "#8c877f" };
        return (
          <li key={s.id} className="flex items-center gap-3 border-b border-[#f3f0ea] py-1.5 last:border-0">
            <span className="min-w-0 flex-1 truncate text-xs text-[#1b1f3b]">{s.full_name}</span>
            <span className="text-[11px] tabular-nums text-[#a19c94]">{s.student_number}</span>
            <Pill text={status ?? "Not marked"} {...style} />
          </li>
        );
      })}
    </ol>
  );
}

const MARK_TONE: Record<string, string> = {
  P: "bg-[#e9f6ee] text-[#1f7a45]",
  L: "bg-[#fff4e0] text-[#9a6700]",
  A: "bg-[#fdecea] text-[#b42318]",
  "": "text-[#b3aea6]",
};

type GridPeriod = "all" | (typeof TERMS)[number];

/** Every student down, every class date across: who was present, late or absent. */
function ClassRecordGrid({ classId, snapshot, today }: { classId: string; snapshot: AcademySnapshot; today: string }) {
  const [which, setWhich] = useState<GridPeriod>("all");
  const [q, setQ] = useState("");
  const sessions = useMemo(() => snapshot.sessions.filter((x) => x.class_id === classId), [snapshot, classId]);
  const cancelled = useMemo(() => (snapshot.cancelledSessions ?? []).filter((x) => x.class_id === classId), [snapshot, classId]);
  const status = useMemo(() => {
    const ids = new Set(sessions.map((x) => x.id));
    const m = new Map<string, string | null>();
    for (const r of snapshot.records) if (ids.has(r.session_id)) m.set(`${r.session_id}|${r.student_id}`, r.status);
    return m;
  }, [snapshot, sessions]);
  const period: ReportPeriod = which === "all" ? { kind: "all" } : { kind: "term", term: which };
  const report = useMemo(
    () =>
      buildClassReport({
        sessions,
        cancelled,
        roster: (snapshot.rosters.get(classId) ?? []).map((st) => ({ id: st.id, number: st.student_number, name: st.full_name })),
        statusOf: (sid, stid) => status.get(`${sid}|${stid}`),
        period,
        today,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sessions, cancelled, snapshot, classId, status, which, today],
  );
  const first = [...sessions, ...cancelled].map((x) => x.attendance_date ?? "").filter((d) => d && d <= today).sort()[0];
  const windows = first ? gradingWindows(first) : null;
  const t = q.trim().toLowerCase();
  const rows = t ? report.rows.filter((r) => r.name.toLowerCase().includes(t)) : report.rows;
  const w = which === "all" ? null : windows?.find((x) => x.term === which) ?? null;

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <Segmented<GridPeriod>
          label="Grading period"
          value={which}
          onChange={setWhich}
          options={[["all", "Whole semester"], ...TERMS.map((x) => [x, TERM_LABEL[x]] as [GridPeriod, string])]}
        />
        <label className="flex h-10 min-w-[160px] flex-1 items-center gap-2 rounded-xl border border-[#e4e0d9] bg-white px-3 text-[#a19c94] focus-within:border-[#3f51c5]">
          <Search size={14} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a student" className="w-full bg-transparent text-xs text-[#1b1f3b] outline-none" />
        </label>
      </div>
      {which !== "all" && (
        <p className="mt-2 text-[11px] text-[#8c877f]">
          {w ? (w.to ? spanLabel(w.from, w.to) : `From ${formatShort(w.from)} to the end of the semester`) : "No classes recorded yet"} · counted from the first class meeting
        </p>
      )}
      {report.dates.length === 0 ? (
        <div className="mt-4"><EmptyState title="No attendance in this period" body={which === "all" ? "The instructor hasn't taken attendance for this class yet." : "Pick another grading period."} /></div>
      ) : (
        <div className="mt-4 max-h-[58vh] overflow-auto rounded-2xl bg-white ring-1 ring-[#e8e4dd]">
          <table className="w-full border-separate border-spacing-0 text-left text-xs">
            <thead className="sticky top-0 z-10 bg-white text-[10px] text-[#8c877f]">
              <tr>
                <th className="sticky left-0 z-10 border-b border-[#f0ece6] bg-white px-3 py-2 font-semibold">Student</th>
                {report.dates.map((d) => (
                  <th key={d} className="border-b border-[#f0ece6] px-1 py-2 text-center font-semibold">
                    <span className="block text-[9px] uppercase text-[#b3aea6]">{weekdayShort(d)}</span>
                    <span className="whitespace-nowrap text-[#4b4a46]">{formatShort(d)}</span>
                  </th>
                ))}
                <th className="border-b border-[#f0ece6] px-2 text-center font-semibold" style={{ color: STATUS_STYLE.Present.fg }}>P</th>
                <th className="border-b border-[#f0ece6] px-2 text-center font-semibold" style={{ color: STATUS_STYLE.Late.fg }}>L</th>
                <th className="border-b border-[#f0ece6] px-2 pr-3 text-center font-semibold" style={{ color: STATUS_STYLE.Absent.fg }}>A</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, n) => (
                <tr key={r.id} className="hover:bg-[#fbfaf8]">
                  <td className="sticky left-0 whitespace-nowrap border-b border-[#f3f0ea] bg-white px-3 py-1.5">
                    <span className="mr-2 inline-block w-5 text-right text-[10px] tabular-nums text-[#b3aea6]">{n + 1}</span>
                    <span className="font-semibold text-[#1b1f3b]">{r.name}</span>
                  </td>
                  {r.marks.map((m, i) => (
                    <td key={i} className="border-b border-[#f3f0ea] px-0.5 text-center">
                      <span className={`inline-grid h-6 w-6 place-items-center rounded-md text-[11px] font-bold ${MARK_TONE[m]}`} title={`${formatShort(report.dates[i])}: ${m === "P" ? "Present" : m === "L" ? "Late" : m === "A" ? "Absent" : "Not marked"}`}>{m || "–"}</span>
                    </td>
                  ))}
                  <td className="border-b border-[#f3f0ea] px-2 text-center font-bold tabular-nums" style={{ color: STATUS_STYLE.Present.fg }}>{r.present}</td>
                  <td className="border-b border-[#f3f0ea] px-2 text-center font-bold tabular-nums" style={{ color: STATUS_STYLE.Late.fg }}>{r.late}</td>
                  <td className="border-b border-[#f3f0ea] px-2 pr-3 text-center font-bold tabular-nums" style={{ color: STATUS_STYLE.Absent.fg }}>{r.absent}</td>
                </tr>
              ))}
              {rows.length === 0 && <tr><td colSpan={report.dates.length + 4} className="p-6 text-center text-xs text-[#8c877f]">No student matches “{q}”.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-2 text-[11px] text-[#8c877f]">P = Present · L = Late (counts as attended) · A = Absent · – = not marked{report.cancelledDates.length ? ` · No class on ${report.cancelledDates.map(formatShort).join(", ")}` : ""}</p>
    </div>
  );
}

function ClassSessionsPanel({ row, person, sessions, snapshot, threshold, missedDates = [], onClose }: { row: ClassMonitor; person: PhotoPerson | null; sessions: SessionSummary[]; snapshot: AcademySnapshot; threshold: number; missedDates?: string[]; onClose: () => void }) {
  const [expanded, setExpanded] = useState<string | null>(sessions[0]?.sessionId ?? null);
  const [tab, setTab] = useState<"students" | "dates">("students");
  const hue = hueFor(row.subjectCode);
  const today = toKey(new Date());
  return createPortal(
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label={`${row.subjectCode} attendance`}>
      <button className="absolute inset-0 bg-[#1b1f3b]/40 backdrop-blur-[2px] motion-safe:animate-[fadeIn_.18s_ease-out]" onClick={onClose} aria-label="Close" />
      <div className={`relative flex h-full w-full flex-col bg-[#f7f6f3] shadow-2xl motion-safe:animate-[slideInRight_.22s_ease-out] ${tab === "students" ? "max-w-[1000px]" : "max-w-[600px]"}`}>
        <div className="relative bg-white px-6 pb-4 pt-6" style={{ boxShadow: `inset 0 4px 0 ${hue.ink}` }}>
          <button onClick={onClose} className="absolute right-4 top-4 grid h-9 w-9 place-items-center rounded-full text-[#77736d] hover:bg-[#f2efe9]" aria-label="Close"><X size={18} /></button>
          <div className="flex items-start gap-4 pr-10">
            <SubjectMark code={row.subjectCode} size={48} />
            <div className="min-w-0">
              <h2 className="font-display text-lg font-extrabold text-[#1b1f3b]">{row.subjectCode} {row.subjectName}</h2>
              <p className="text-xs text-[#77736d]">{[cnLabel(row.cn), row.section, `${row.enrolled} students`].filter(Boolean).join(", ")}</p>
              <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#57534e]">
                <span className="inline-flex items-center gap-1.5">
                  {person ? <Avatar person={person} size={22} /> : <UserCircleDashed size={20} className="text-[#9a6700]" />}
                  <b className="text-[#1b1f3b]">{row.instructorName ?? "No instructor"}</b>
                </span>
                <span className="text-[#8c877f]">{plural(row.held, "class day")} with attendance{row.cancelled ? `, ${row.cancelled} no class` : ""}</span>
              </p>
            </div>
          </div>
          {missedDates.length > 0 && (
            <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm reg-ink-2">
              <Stamp tone="missed">{plural(missedDates.length, "missed class day")}</Stamp>
              <span>{listDates(missedDates, 8)}</span>
            </div>
          )}
          <div className="mt-4">
            <Segmented<"students" | "dates">
              label="View"
              value={tab}
              onChange={setTab}
              options={[["students", "Students and dates"], ["dates", "One date at a time"]]}
            />
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
          {tab === "students" ? (
            <ClassRecordGrid classId={row.classId} snapshot={snapshot} today={today} />
          ) : sessions.length === 0 ? (
            <EmptyState title="No attendance yet" body={row.instructorName ? `${row.instructorName} hasn't taken attendance for this class.` : "Assign an instructor so attendance can be taken."} />
          ) : (
            <ul className="space-y-2">
              {sessions.map((s) => {
                const isOpen = expanded === s.sessionId;
                return (
                  <li key={s.sessionId} className="rounded-2xl bg-white">
                    <button onClick={() => setExpanded(isOpen ? null : s.sessionId)} aria-expanded={isOpen} className="flex w-full items-center gap-3 px-4 py-3 text-left">
                      <span className="min-w-0 flex-1">
                        <strong className="block text-sm text-[#1b1f3b]">{prettyDate(s.date)}</strong>
                        <TallyChips tally={s.tally} />
                      </span>
                      <strong className="font-display text-sm tabular-nums" style={{ color: rateTone(s.rate, threshold) }}>{s.tally.total ? `${s.rate}%` : "–"}</strong>
                      <ChevronDown size={14} className={`text-[#a19c94] transition ${isOpen ? "rotate-180" : ""}`} />
                    </button>
                    {isOpen && (
                      <div className="border-t border-[#f3f0ea] px-4 pb-3">
                        {s.tally.total < s.enrolled && (
                          <p className="mt-2 text-[11px] text-[#8a5d12]">{s.enrolled - s.tally.total} of {s.enrolled} students were not marked.</p>
                        )}
                        <SessionStudents snapshot={snapshot} session={s} />
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

/* ------------------------------------------------------------------ */
/* Records: every session, or every student mark                       */
/* ------------------------------------------------------------------ */

export type RecordRow = {
  id: string;
  date: string;
  studentId: string;
  studentName: string;
  subject: string;
  subjectCode: string;
  cn: string;
  faculty: string;
  status: string;
};

const PAGE = 25;

export function RecordsView({ snapshot, directory, today, threshold, rows }: Common & { rows: RecordRow[] }) {
  const sessions = useMemo(() => summarizeSessions(snapshot, directory, today), [snapshot, directory, today]);
  const [tab, setTab] = useState<"sessions" | "students">("sessions");
  const [query, setQuery] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [subject, setSubject] = useState("all");
  const [instructor, setInstructor] = useState("all");
  const [status, setStatus] = useState("all");
  const [page, setPage] = useState(1);
  const [expanded, setExpanded] = useState<string | null>(null);

  const subjectOptions = useMemo(
    () => Array.from(new Map(sessions.map((s) => [s.subjectCode, `${s.subjectCode} ${s.subjectName}`.trim()])).entries()).sort((a, b) => a[0].localeCompare(b[0])),
    [sessions],
  );
  const instructorOptions = useMemo(() => Array.from(new Set(sessions.map((s) => s.instructorName))).sort(), [sessions]);

  const inRange = (date: string) => (!from || date >= from) && (!to || date <= to);
  const q = query.trim().toLowerCase();

  const shownSessions = sessions.filter(
    (s) =>
      inRange(s.date) &&
      (subject === "all" || s.subjectCode === subject) &&
      (instructor === "all" || s.instructorName === instructor) &&
      (!q || [s.subjectCode, s.subjectName, s.cn, s.section, s.instructorName].join(" ").toLowerCase().includes(q)),
  );
  const shownRows = rows.filter(
    (r) =>
      r.date <= today &&
      inRange(r.date) &&
      (subject === "all" || r.subjectCode === subject) &&
      (instructor === "all" || (r.faculty || "No instructor") === instructor) &&
      (status === "all" || r.status === status) &&
      (!q || [r.studentName, r.studentId, r.subjectCode, r.subject, r.cn, r.faculty].join(" ").toLowerCase().includes(q)),
  );

  const total = tab === "sessions" ? shownSessions.length : shownRows.length;
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const current = Math.min(page, pages);
  const slice = <T,>(list: T[]) => list.slice((current - 1) * PAGE, current * PAGE);

  const resetPage = <T,>(setter: (v: T) => void) => (v: T) => {
    setter(v);
    setPage(1);
  };

  const exportCsv = () => {
    if (tab === "sessions") {
      downloadCsv(
        `attendance-sessions-${today}.csv`,
        toCsv(
          ["Date", "Subject code", "Subject", "CN", "Section", "Instructor", "Present", "Late", "Absent", "Marked", "Enrolled", "Attendance %"],
          shownSessions.map((s) => [s.date, s.subjectCode, s.subjectName, s.cn, s.section, s.instructorName, s.tally.present, s.tally.late, s.tally.absent, s.tally.total, s.enrolled, s.rate]),
        ),
      );
    } else {
      downloadCsv(
        `attendance-records-${today}.csv`,
        toCsv(
          ["Date", "Student ID", "Student", "Subject code", "Subject", "CN", "Instructor", "Status"],
          shownRows.map((r) => [r.date, r.studentId, r.studentName, r.subjectCode, r.subject, r.cn, r.faculty || "No instructor", r.status]),
        ),
      );
    }
  };

  const filtersActive = !!(query || from || to || subject !== "all" || instructor !== "all" || status !== "all");
  const select = "h-10 rounded-xl border border-[#e4e0d9] bg-white px-3 text-xs font-semibold text-[#1b1f3b] outline-none";

  return (
    <main className="px-4 py-6 sm:px-8 sm:py-8">
      <div className="mx-auto max-w-6xl">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <PageTitle title="Attendance records">
            {sessions.length === 0
              ? "No attendance has been taken yet."
              : `${sessions.length} sessions and ${rows.filter((r) => r.date <= today).length} student marks, up to today. Future-dated sessions are left out.`}
          </PageTitle>
          <button onClick={exportCsv} disabled={total === 0} className="inline-flex h-10 items-center gap-2 rounded-xl border border-[#e4e0d9] bg-white px-4 text-xs font-bold text-[#1b1f3b] hover:border-[#c9c3b9] disabled:opacity-40">
            <Download size={15} /> Download CSV
          </button>
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-2">
          <div className="flex h-10 rounded-xl border border-[#e4e0d9] bg-white p-1" role="tablist" aria-label="View">
            {([["sessions", "Sessions"], ["students", "Student marks"]] as const).map(([key, label]) => (
              <button key={key} role="tab" aria-selected={tab === key} onClick={() => { setTab(key); setPage(1); }} className={`rounded-lg px-3 text-xs font-bold transition ${tab === key ? "bg-[#1b1f3b] text-white" : "text-[#77736d] hover:text-[#1b1f3b]"}`}>
                {label}
              </button>
            ))}
          </div>
          <label className="flex h-10 min-w-[200px] flex-1 items-center gap-2 rounded-xl border border-[#e4e0d9] bg-white px-3 text-[#a19c94] focus-within:border-[#3f51c5]">
            <Search size={15} />
            <input value={query} onChange={(e) => resetPage(setQuery)(e.target.value)} placeholder={tab === "sessions" ? "Search subject, CN or instructor" : "Search student name or ID"} className="w-full bg-transparent text-sm text-[#1b1f3b] outline-none placeholder:text-[#b3aea6]" />
          </label>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <label className="flex h-10 items-center gap-2 rounded-xl border border-[#e4e0d9] bg-white px-3 text-xs text-[#77736d]">
            From <input type="date" value={from} max={to || today} onChange={(e) => resetPage(setFrom)(e.target.value)} className="bg-transparent text-xs font-semibold text-[#1b1f3b] outline-none" />
          </label>
          <label className="flex h-10 items-center gap-2 rounded-xl border border-[#e4e0d9] bg-white px-3 text-xs text-[#77736d]">
            To <input type="date" value={to} min={from || undefined} max={today} onChange={(e) => resetPage(setTo)(e.target.value)} className="bg-transparent text-xs font-semibold text-[#1b1f3b] outline-none" />
          </label>
          <select value={subject} onChange={(e) => resetPage(setSubject)(e.target.value)} aria-label="Subject" className={select}>
            <option value="all">Every subject</option>
            {subjectOptions.map(([code, label]) => <option key={code} value={code}>{label}</option>)}
          </select>
          <select value={instructor} onChange={(e) => resetPage(setInstructor)(e.target.value)} aria-label="Instructor" className={select}>
            <option value="all">Every instructor</option>
            {instructorOptions.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
          {tab === "students" && (
            <select value={status} onChange={(e) => resetPage(setStatus)(e.target.value)} aria-label="Status" className={select}>
              <option value="all">Any status</option>
              <option value="Present">Present</option>
              <option value="Late">Late</option>
              <option value="Absent">Absent</option>
            </select>
          )}
          {filtersActive && (
            <button onClick={() => { setQuery(""); setFrom(""); setTo(""); setSubject("all"); setInstructor("all"); setStatus("all"); setPage(1); }} className="h-10 px-2 text-xs font-bold text-[#3f51c5]">
              Clear filters
            </button>
          )}
        </div>

        <div className="mt-4">
          {total === 0 ? (
            <EmptyState title={sessions.length === 0 ? "No attendance yet" : "Nothing matches"} body={sessions.length === 0 ? "Records appear here after instructors take attendance." : "Try a wider date range or clear the filters."} />
          ) : tab === "sessions" ? (
            <ul className="space-y-2">
              {slice(shownSessions).map((s) => {
                const isOpen = expanded === s.sessionId;
                return (
                  <li key={s.sessionId} className="overflow-hidden rounded-2xl bg-white ring-1 ring-[#e8e4dd]">
                    <button onClick={() => setExpanded(isOpen ? null : s.sessionId)} aria-expanded={isOpen} className="grid w-full gap-3 px-4 py-3 text-left transition hover:bg-[#fbfaf8] sm:grid-cols-[120px_minmax(0,1.4fr)_minmax(0,1fr)_auto] sm:items-center sm:gap-5 sm:px-5">
                      <span className="text-xs font-bold text-[#1b1f3b]">{prettyDate(s.date)}</span>
                      <span className="flex min-w-0 items-center gap-3">
                        <SubjectMark code={s.subjectCode} size={32} />
                        <span className="min-w-0">
                          <strong className="block truncate text-sm text-[#1b1f3b]">{s.subjectCode} {s.subjectName}</strong>
                          <span className="block truncate text-xs text-[#8c877f]">{[s.cn, s.section, s.instructorName].filter(Boolean).join(", ")}</span>
                        </span>
                      </span>
                      <TallyChips tally={s.tally} />
                      <span className="flex items-center gap-3 sm:justify-end">
                        <strong className="font-display text-sm tabular-nums" style={{ color: rateTone(s.rate, threshold) }}>{s.tally.total ? `${s.rate}%` : "–"}</strong>
                          <ChevronDown size={14} className={`text-[#a19c94] transition ${isOpen ? "rotate-180" : ""}`} />
                      </span>
                    </button>
                    {isOpen && (
                      <div className="border-t border-[#f3f0ea] px-4 pb-3 sm:px-5">
                        <SessionStudents snapshot={snapshot} session={s} />
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="overflow-x-auto rounded-2xl bg-white ring-1 ring-[#e8e4dd]">
              <table className="w-full min-w-[720px] text-left text-xs">
                <thead>
                  <tr className="border-b border-[#f0ece6] text-[11px] text-[#8c877f]">
                    <th className="px-5 py-3 font-semibold normal-case tracking-normal">Date</th>
                    <th className="py-3 font-semibold normal-case tracking-normal">Student</th>
                    <th className="py-3 font-semibold normal-case tracking-normal">Class</th>
                    <th className="py-3 font-semibold normal-case tracking-normal">Instructor</th>
                    <th className="py-3 pr-5 font-semibold normal-case tracking-normal">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {slice(shownRows).map((r) => (
                    <tr key={r.id} className="border-b border-[#f3f0ea] last:border-0">
                      <td className="px-5 py-2.5 tabular-nums text-[#4b4a46]">{prettyDate(r.date, false)}</td>
                      <td className="py-2.5"><strong className="block text-[#1b1f3b]">{r.studentName}</strong><span className="tabular-nums text-[#a19c94]">{r.studentId}</span></td>
                      <td className="py-2.5"><span className="font-semibold" style={{ color: hueFor(r.subjectCode).ink }}>{r.subjectCode}</span> <span className="text-[#8c877f]">{r.cn}</span></td>
                      <td className="py-2.5 text-[#4b4a46]">{r.faculty || "No instructor"}</td>
                      <td className="py-2.5 pr-5"><Pill text={r.status} {...(STATUS_STYLE[r.status] ?? STATUS_STYLE.Excused)} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {total > PAGE && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-xs text-[#77736d]">
            <span>
              Showing {(current - 1) * PAGE + 1} to {Math.min(current * PAGE, total)} of {total}
            </span>
            <div className="flex items-center gap-1.5">
              <button onClick={() => setPage(current - 1)} disabled={current === 1} className="h-9 rounded-[10px] bg-white px-3 font-bold text-[#1b1f3b] ring-1 ring-[#e4e0d9] disabled:opacity-40">Previous</button>
              <span className="px-2 tabular-nums">Page {current} of {pages}</span>
              <button onClick={() => setPage(current + 1)} disabled={current === pages} className="h-9 rounded-[10px] bg-white px-3 font-bold text-[#1b1f3b] ring-1 ring-[#e4e0d9] disabled:opacity-40">Next</button>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
