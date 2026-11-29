import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { Copy, Plus, Search, Trash2, Upload, X, Users, KeyRound, UserRound, Clock, Building2 } from "@/components/icons";
import PersonEmailLookup from "@/components/profile/PersonEmailLookup";
import { Avatar } from "@/components/profile/ProfileView";
import { EmptyState, SubjectMark, WeekStrip, hueFor, timeRange } from "@/components/academy/ui";
import Segmented from "@/components/academy/Segmented";
import { Stamp } from "@/components/academy/register";
import GlyphHeader from "@/components/GlyphHeader";
import { GlyphSheet } from "@/components/glyphs";
import { CaretRight } from "@phosphor-icons/react";
import { usePeople } from "@/lib/usePeople";
import { displayName, type Person } from "@/lib/people";
import {
  assignInstructorToClass,
  deleteClass,
  generateAssignmentCode,
  getClassAttendanceUsage,
  unassignInstructor,
  type ClassOffering,
} from "@/lib/class-offerings";
import { logAudit, withTimeout } from "@/lib/academic";
import { supabase } from "@/lib/supabase";

export type RosterStudent = { id: string; studentNumber: string; name: string };

type Props = {
  classes: ClassOffering[];
  rosterOf: (classId: string) => RosterStudent[];
  actorId: string | null;
  onCreate: () => void;
  onImport: () => void;
  /** Open this class right away (e.g. just created). */
  focusClassId?: string | null;
  onFocusHandled?: () => void;
  /** Top admin looking at a department that isn't theirs: no changes. */
  readOnly?: boolean;
};

type View = "instructors" | "subjects" | "classes";

const NO_INSTRUCTOR = "none";

type InstructorCard = { key: string; name: string; person?: Person; items: ClassOffering[]; subjects: string[]; students: number };

function bySubject(items: ClassOffering[]) {
  const map = new Map<string, { code: string; name: string; items: ClassOffering[] }>();
  for (const c of items) {
    const key = c.subjectCode || c.subjectName || "—";
    const group = map.get(key) ?? { code: c.subjectCode, name: c.subjectName, items: [] };
    group.items.push(c);
    map.set(key, group);
  }
  return Array.from(map.values()).sort((a, b) => a.code.localeCompare(b.code));
}

function codeStatusText(status: string | null | undefined, assigned: boolean): { text: string; tone: string } {
  if (status === "active") return assigned ? { text: "Class has an instructor", tone: "#77736d" } : { text: "Ready — share it with the instructor", tone: "#2f7d4f" };
  if (status === "used") return { text: "Already used", tone: "#77736d" };
  if (status === "inactive") return { text: "Replaced by a newer code", tone: "#77736d" };
  return assigned ? { text: "Not needed: class has an instructor", tone: "#77736d" } : { text: "No code yet", tone: "#a8741a" };
}

/** Admin: every class, grouped by instructor or by subject, with a side panel for one class. */
export default function ClassesWorkspace({ classes, rosterOf, actorId, onCreate, onImport, focusClassId, onFocusHandled, readOnly = false }: Props) {
  const [query, setQuery] = useState("");
  const [view, setView] = useState<View>("instructors");
  const [instructorKey, setInstructorKey] = useState<string | null>(null);
  const [onlyUnassigned, setOnlyUnassigned] = useState(false);
  const [yearLevel, setYearLevel] = useState("all");
  const [openId, setOpenId] = useState<string | null>(null);
  const people = usePeople();
  const peopleById = useMemo(() => new Map((people.data ?? []).map((p) => [p.id, p])), [people.data]);

  useEffect(() => {
    if (focusClassId) {
      setOpenId(focusClassId);
      onFocusHandled?.();
    }
  }, [focusClassId, onFocusHandled]);

  const yearLevels = useMemo(
    () => Array.from(new Set(classes.map((c) => c.yearLevel).filter(Boolean))).sort(),
    [classes],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return classes.filter((c) => {
      if (onlyUnassigned && c.instructorId) return false;
      if (yearLevel !== "all" && c.yearLevel !== yearLevel) return false;
      if (!q) return true;
      return [c.subjectCode, c.subjectName, c.cn, c.yearLevel, c.set, c.room, c.day, c.instructorName ?? "", c.assignmentCode ?? ""]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [classes, query, onlyUnassigned, yearLevel]);

  const groups = useMemo(() => bySubject(filtered), [filtered]);

  const instructors = useMemo<InstructorCard[]>(() => {
    const map = new Map<string, InstructorCard>();
    for (const c of filtered) {
      const key = c.instructorId ?? NO_INSTRUCTOR;
      const person = c.instructorId ? peopleById.get(c.instructorId) : undefined;
      const card = map.get(key) ?? { key, name: key === NO_INSTRUCTOR ? "Needs an instructor" : c.instructorName ?? (person ? displayName(person) : "Instructor"), person, items: [], subjects: [], students: 0 };
      card.items.push(c);
      if (!card.subjects.includes(c.subjectCode)) card.subjects.push(c.subjectCode);
      card.students += c.studentIds.length;
      map.set(key, card);
    }
    return Array.from(map.values()).sort((a, b) => (a.key === NO_INSTRUCTOR ? 1 : b.key === NO_INSTRUCTOR ? -1 : a.name.localeCompare(b.name)));
  }, [filtered, peopleById]);
  const chosen = instructorKey ? instructors.find((i) => i.key === instructorKey) ?? null : null;

  const totals = useMemo(() => {
    const subjects = new Set(classes.map((c) => c.subjectCode)).size;
    const unassigned = classes.filter((c) => !c.instructorId).length;
    const students = classes.reduce((sum, c) => sum + c.studentIds.length, 0);
    return { subjects, unassigned, students };
  }, [classes]);

  const open = openId ? classes.find((c) => c.id === openId) ?? null : null;

  return (
    <main className="px-4 py-6 sm:px-8 sm:py-8">
      <div className="mx-auto max-w-6xl">
        <GlyphHeader
          glyph={GlyphSheet}
          accent="#8ea2ff"
          title="Classes and subjects"
          right={
            !readOnly && (
              <div className="flex gap-2">
                <button onClick={onImport} className="btn btn-secondary"><Upload size={15} /> Import list</button>
                <button onClick={onCreate} className="btn btn-primary"><Plus size={15} /> Create class</button>
              </div>
            )
          }
        >
          {classes.length === 0
            ? "Nothing scheduled yet. Create a class or import your class list."
            : `${classes.length} ${classes.length === 1 ? "class" : "classes"} across ${totals.subjects} ${totals.subjects === 1 ? "subject" : "subjects"}, ${totals.students} students enrolled.`}
          {totals.unassigned > 0 && (
            <button onClick={() => setOnlyUnassigned(true)} className="ml-1 font-semibold underline-offset-2 hover:underline" style={{ color: "var(--reg-wait)" }}>
              {totals.unassigned} still {totals.unassigned === 1 ? "needs" : "need"} an instructor.
            </button>
          )}
        </GlyphHeader>

        <div className="mt-7 flex flex-wrap items-center gap-2">
          <label className="flex h-10 min-w-[220px] flex-1 items-center gap-2 rounded-xl border border-[#e4e0d9] bg-white px-3 text-[#a19c94] focus-within:border-[#3f51c5]">
            <Search size={15} />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search subject, CN, set, room, instructor or code"
              className="w-full bg-transparent text-sm text-[#1b1f3b] outline-none placeholder:text-[#b3aea6]"
            />
          </label>
          {yearLevels.length > 1 && (
            <select
              value={yearLevel}
              onChange={(event) => setYearLevel(event.target.value)}
              aria-label="Year level"
              className="h-10 rounded-xl border border-[#e4e0d9] bg-white px-3 text-xs font-semibold text-[#1b1f3b] outline-none"
            >
              <option value="all">Every year level</option>
              {yearLevels.map((y) => (
                <option key={y} value={y}>{y}</option>
              ))}
            </select>
          )}
          <button
            onClick={() => setOnlyUnassigned((v) => !v)}
            aria-pressed={onlyUnassigned}
            className={`h-10 rounded-xl border px-3 text-xs font-bold transition ${onlyUnassigned ? "border-[#edcf9f] bg-[#fff4e0] text-[#7a5410]" : "border-[#e4e0d9] bg-white text-[#4b4a46] hover:border-[#c9c3b9]"}`}
          >
            Needs instructor
          </button>
          <Segmented<View>
            label="Layout"
            value={view}
            onChange={(v) => { setView(v); setInstructorKey(null); }}
            options={[["instructors", "By instructor"], ["subjects", "By subject"], ["classes", "Table"]]}
          />
        </div>

        <div className="mt-6">
          {classes.length === 0 ? (
            <EmptyState
              title="No classes yet"
              body="Create a class by hand, or import the Excel/CSV class list from the registrar. Students in the file are enrolled automatically."
              action={
                readOnly ? undefined : (
                  <button onClick={onCreate} className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#1b1f3b] px-4 text-xs font-bold text-white">
                    <Plus size={15} /> Create class
                  </button>
                )
              }
            />
          ) : filtered.length === 0 ? (
            <EmptyState title="Nothing matches" body="Try a different word, or clear the filters." action={
              <button onClick={() => { setQuery(""); setOnlyUnassigned(false); setYearLevel("all"); }} className="text-xs font-bold text-[#3f51c5]">Clear filters</button>
            } />
          ) : view === "instructors" && !chosen ? (
            <div>
              <p className="mb-3 text-sm text-[#8c877f]">{(() => { const n = instructors.filter((i) => i.key !== NO_INSTRUCTOR).length; return `${n} ${n === 1 ? "instructor" : "instructors"}. Open one to see only their subjects and classes.`; })()}</p>
              <ul className="grid gap-x-5 gap-y-3 sm:grid-cols-2 xl:grid-cols-3">
                {instructors.map((card) => {
                  const none = card.key === NO_INSTRUCTOR;
                  const subjects = bySubject(card.items);
                  return (
                    <li key={card.key}>
                      <button onClick={() => setInstructorKey(card.key)} className="reg-folder group">
                        <span className="reg-folder-tab" style={{ color: none ? "var(--reg-wait)" : "var(--reg-ink-2)" }}>
                          {none ? `${card.items.length} ${card.items.length === 1 ? "class needs" : "classes need"} an instructor` : `${card.subjects.length} ${card.subjects.length === 1 ? "subject" : "subjects"}, ${card.items.length} ${card.items.length === 1 ? "class" : "classes"}`}
                        </span>
                        <span className="reg-folder-body px-5 pb-4 pt-4">
                          <span className="flex items-center gap-3.5">
                            {none ? (
                              <span className="grid h-[52px] w-[52px] shrink-0 place-items-center rounded-full reg-well" style={{ color: "var(--reg-wait)" }}><UserRound size={24} /></span>
                            ) : (
                              <Avatar person={card.person ?? { full_name: card.name, username: null, email: null, avatar_url: null }} size={52} />
                            )}
                            <span className="min-w-0 flex-1">
                              <strong className="font-head block truncate text-lg font-bold leading-tight reg-ink">{none ? "No instructor yet" : card.name}</strong>
                              <span className="block truncate text-[13px] reg-muted">{none ? "Assign someone so attendance can be taken" : card.person?.email ?? `${card.students} students`}</span>
                            </span>
                            <CaretRight size={18} weight="bold" className="shrink-0 reg-muted transition group-hover:translate-x-1" />
                          </span>
                          <span className="mt-4 block space-y-1.5 border-t pt-3 reg-rule">
                            {subjects.slice(0, 4).map((g) => (
                              <span key={g.code + g.name} className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-3 text-[13px]">
                                <span className="min-w-0 truncate"><b style={{ color: hueFor(g.code).ink }}>{g.code || "No code"}</b> <span className="reg-ink-2">{g.name}</span></span>
                                <span className="whitespace-nowrap text-xs tabular-nums reg-muted">{g.items.length} {g.items.length === 1 ? "class" : "classes"}</span>
                              </span>
                            ))}
                            {subjects.length > 4 && <span className="block text-xs reg-muted">and {subjects.length - 4} more {subjects.length - 4 === 1 ? "subject" : "subjects"}</span>}
                            <span className="block pt-1 text-xs reg-muted">{card.students} {card.students === 1 ? "student" : "students"} in all</span>
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : view === "instructors" && chosen ? (
            <div className="rise-in">
              <button onClick={() => setInstructorKey(null)} className="btn btn-quiet btn-sm -ml-2">‹ All instructors</button>
              <div className="mb-6 mt-3 flex flex-wrap items-center gap-4">
                {chosen.key === NO_INSTRUCTOR ? (
                  <span className="grid h-16 w-16 place-items-center rounded-full reg-well" style={{ color: "var(--reg-wait)" }}><UserRound size={28} /></span>
                ) : (
                  <Avatar person={chosen.person ?? { full_name: chosen.name, username: null, email: null, avatar_url: null }} size={64} />
                )}
                <div className="min-w-0 flex-1">
                  <h2 className="font-head truncate text-[28px] font-extrabold leading-tight reg-ink">{chosen.key === NO_INSTRUCTOR ? "Classes with no instructor" : chosen.name}</h2>
                  <p className="text-[15px] reg-ink-2">
                    {chosen.subjects.length} {chosen.subjects.length === 1 ? "subject" : "subjects"}, {chosen.items.length} {chosen.items.length === 1 ? "class" : "classes"}, {chosen.students} students
                    {chosen.person?.email && <span className="reg-muted">. {chosen.person.email}</span>}
                  </p>
                </div>
              </div>
              <div className="space-y-5">
                {bySubject(chosen.items).map((g) => (
                  <SubjectSheet key={g.code + g.name} group={g} peopleById={peopleById} onOpen={setOpenId} />
                ))}
              </div>
            </div>
          ) : view === "subjects" ? (
            <div className="space-y-5">
              {groups.map((g) => (
                <SubjectSheet key={g.code + g.name} group={g} peopleById={peopleById} onOpen={setOpenId} />
              ))}
            </div>
          ) : (
            <ClassTable items={filtered} onOpen={(id) => setOpenId(id)} />
          )}
        </div>
      </div>

      {open && (
        <ClassPanel
          key={open.id}
          item={open}
          roster={rosterOf(open.id)}
          instructor={open.instructorId ? peopleById.get(open.instructorId) ?? null : null}
          actorId={actorId}
          readOnly={readOnly}
          onClose={() => setOpenId(null)}
        />
      )}
    </main>
  );
}

/** One subject as a sheet: its colour down the left edge, its classes as rows. */
function SubjectSheet({ group: g, peopleById, onOpen }: { group: ReturnType<typeof bySubject>[number]; peopleById: Map<string, Person>; onOpen: (id: string) => void }) {
  const hue = hueFor(g.code);
  const term = g.items[0]?.semester ? [g.items[0].semester, g.items[0].academicYear].filter(Boolean).join(", ") : "";
  const students = g.items.reduce((sum, c) => sum + c.studentIds.length, 0);
  return (
    <section className="reg-sheet overflow-hidden" style={{ boxShadow: `inset 5px 0 0 ${hue.ink}, inset 0 0 0 1px var(--reg-edge)` }}>
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1 px-5 pb-3 pt-5 sm:px-6">
        <h3 className="font-head min-w-0 text-[19px] font-bold leading-snug reg-ink">
          <span style={{ color: hue.ink }}>{g.code || "No code"}</span> {g.name}
        </h3>
        <p className="text-[13px] reg-muted">
          {g.items.length} {g.items.length === 1 ? "class" : "classes"}, {students} students{term ? `. ${term}` : ""}
        </p>
      </div>
      <ul>
        {g.items.map((c) => (
          <ClassRow key={c.id} item={c} person={c.instructorId ? peopleById.get(c.instructorId) : undefined} onOpen={() => onOpen(c.id)} showSubject={false} />
        ))}
      </ul>
    </section>
  );
}

type SortKey = "subject" | "cn" | "section" | "schedule" | "room" | "students" | "instructor";

/** Every class as one sortable table: quick to scan when there are many. */
function ClassTable({ items, onOpen }: { items: ClassOffering[]; onOpen: (id: string) => void }) {
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "subject", dir: 1 });
  const value = (c: ClassOffering, key: SortKey): string | number => {
    switch (key) {
      case "subject": return `${c.subjectCode} ${c.subjectName}`;
      case "cn": return c.cn;
      case "section": return `${c.yearLevel} ${c.set}`;
      case "schedule": return `${c.day} ${c.startTime}`;
      case "room": return c.room;
      case "students": return c.studentIds.length;
      case "instructor": return c.instructorName ?? "~";
    }
  };
  const rows = [...items].sort((a, b) => {
    const x = value(a, sort.key);
    const y = value(b, sort.key);
    const d = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true });
    return d * sort.dir || a.subjectCode.localeCompare(b.subjectCode);
  });
  const head = (key: SortKey, label: string, cls = "") => (
    <th className={`reg-th px-3 py-3 font-semibold ${cls}`} aria-sort={sort.key === key ? (sort.dir === 1 ? "ascending" : "descending") : "none"}>
      <button onClick={() => setSort((s) => ({ key, dir: s.key === key ? (s.dir === 1 ? -1 : 1) : 1 }))} className={`inline-flex items-center gap-1 hover:text-[#1b1f3b] ${sort.key === key ? "text-[#1b1f3b]" : ""}`}>
        {label}
        <span aria-hidden className="text-[10px]">{sort.key === key ? (sort.dir === 1 ? "▲" : "▼") : ""}</span>
      </button>
    </th>
  );
  return (
    <div className="reg-sheet overflow-hidden">
     <div className="overflow-x-auto">
      <table className="w-full min-w-[920px] text-left text-sm">
        <thead className="reg-muted">
          <tr className="border-b border-[#f0ece6]">
            {head("subject", "Subject", "pl-5")}
            {head("cn", "CN")}
            {head("section", "Section")}
            {head("schedule", "Schedule")}
            {head("room", "Room")}
            {head("students", "Students", "text-right")}
            {head("instructor", "Instructor", "pr-5")}
          </tr>
        </thead>
        <tbody>
          {rows.map((c) => (
            <tr key={c.id} onClick={() => onOpen(c.id)} onKeyDown={(e) => { if (e.key === "Enter") onOpen(c.id); }} tabIndex={0} className="cursor-pointer border-b border-[#f3f0ea] transition last:border-0 hover:bg-[#fbfaf8] focus-visible:bg-[#fbfaf8] focus-visible:outline-none">
              <td className="py-2.5 pl-5 pr-3">
                <span className="font-semibold" style={{ color: hueFor(c.subjectCode).ink }}>{c.subjectCode}</span>
                <span className="ml-2 text-[#1b1f3b]">{c.subjectName}</span>
              </td>
              <td className="px-3 text-[#4b4a46]">{c.cn || "—"}</td>
              <td className="px-3 text-[#4b4a46]">{[c.yearLevel, c.set ? `Set ${c.set}` : ""].filter(Boolean).join(", ") || "—"}</td>
              <td className="px-3 text-[#4b4a46]"><span className="block">{c.day || "No day set"}</span><span className="text-xs text-[#8c877f]">{timeRange(c.startTime, c.endTime)}</span></td>
              <td className="px-3 text-[#4b4a46]">{c.room || "—"}</td>
              <td className="px-3 text-right tabular-nums text-[#1b1f3b]">{c.studentIds.length}</td>
              <td className="py-2.5 pl-3 pr-5">
                {c.instructorId ? <span className="text-[#1b1f3b]">{c.instructorName ?? "Instructor"}</span> : <Stamp tone="wait">Needs instructor</Stamp>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
     </div>
    </div>
  );
}

function ClassRow({ item, person, onOpen, showSubject }: { item: ClassOffering; person?: Person; onOpen: () => void; showSubject: boolean }) {
  return (
    <li className="border-t reg-rule">
      <button
        onClick={onOpen}
        className="grid w-full gap-3 px-5 py-3.5 text-left transition hover:bg-[#fbfaf8] focus-visible:bg-[#fbfaf8] focus-visible:outline-none sm:grid-cols-[minmax(0,1.2fr)_auto_minmax(0,0.8fr)_minmax(0,1.2fr)] sm:items-center sm:gap-6 sm:px-6"
      >
        <span className="flex min-w-0 items-center gap-3">
          {showSubject && <SubjectMark code={item.subjectCode} size={36} />}
          <span className="min-w-0">
            <strong className="block truncate text-[15px] reg-ink">
              {showSubject ? `${item.subjectCode} ${item.subjectName}`.trim() : item.cn || "No class number"}
            </strong>
            <span className="block truncate text-[13px] reg-muted">
              {showSubject && item.cn ? `${item.cn}, ` : ""}
              {[item.yearLevel, item.set ? `Set ${item.set}` : ""].filter(Boolean).join(", ") || "No year level or set"}
            </span>
          </span>
        </span>
        <span className="flex items-center gap-3 sm:block">
          <WeekStrip day={item.day} hueKey={item.subjectCode} />
          <span className="block text-xs reg-ink-2 sm:mt-1">{timeRange(item.startTime, item.endTime)}</span>
        </span>
        <span className="text-[13px] leading-snug reg-ink-2">
          <span className="block">{item.room || "No room yet"}</span>
          <span className="block reg-muted">{item.studentIds.length} {item.studentIds.length === 1 ? "student" : "students"}</span>
        </span>
        <span className="flex min-w-0 items-center gap-2.5">
          {item.instructorId ? (
            <>
              <Avatar person={person ?? { full_name: item.instructorName, username: null, email: null, avatar_url: null }} size={30} />
              <span className="truncate text-[13px] font-semibold reg-ink">{item.instructorName ?? (person ? displayName(person) : "Instructor")}</span>
            </>
          ) : (
            <Stamp tone="wait">Needs an instructor</Stamp>
          )}
        </span>
      </button>
    </li>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] text-[#8c877f]">{label}</dt>
      <dd className="mt-0.5 truncate text-sm font-semibold text-[#1b1f3b]">{value || "—"}</dd>
    </div>
  );
}

function ClassPanel({
  item,
  roster,
  instructor,
  actorId,
  readOnly,
  onClose,
}: {
  item: ClassOffering;
  roster: RosterStudent[];
  instructor: Person | null;
  actorId: string | null;
  readOnly: boolean;
  onClose: () => void;
}) {
  const hue = hueFor(item.subjectCode);
  const [busy, setBusy] = useState<"" | "assign" | "code" | "delete">("");
  const [picked, setPicked] = useState<Person | null>(null);
  const [changing, setChanging] = useState(!item.instructorId);
  const [studentQuery, setStudentQuery] = useState("");
  const [deleteStep, setDeleteStep] = useState<0 | 1>(0);
  const [usage, setUsage] = useState<{ recordCount: number; sessionCount: number; total: number } | null>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, [busy, onClose]);

  useEffect(() => {
    setChanging(!item.instructorId);
  }, [item.instructorId]);

  const students = useMemo(() => {
    const q = studentQuery.trim().toLowerCase();
    const sorted = [...roster].sort((a, b) => a.name.localeCompare(b.name));
    return q ? sorted.filter((s) => `${s.studentNumber} ${s.name}`.toLowerCase().includes(q)) : sorted;
  }, [roster, studentQuery]);

  const audit = async (action: string, description: string) => {
    try {
      await logAudit(supabase, { userId: actorId, action, description });
    } catch {
      /* best effort */
    }
  };

  const assign = async () => {
    if (!picked || busy) return;
    setBusy("assign");
    try {
      const name = displayName(picked);
      const result = await withTimeout(assignInstructorToClass(item.id, picked.id, name), 30_000, "Instructor assignment");
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      await audit("class.assign", `Assigned ${item.subjectCode} ${item.cn} to ${name} (${picked.email}).`);
      toast.success(`${name} now teaches this class`);
      setPicked(null);
      setChanging(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't assign the instructor.");
    } finally {
      setBusy("");
    }
  };

  const unassign = async () => {
    if (busy) return;
    setBusy("assign");
    try {
      await withTimeout(unassignInstructor(item.id), 30_000, "Instructor removal");
      await audit("class.unassign", `Removed the instructor from ${item.subjectCode} ${item.cn}.`);
      toast.success("Instructor removed. Make a class code or assign someone new.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't remove the instructor.");
    } finally {
      setBusy("");
    }
  };

  const makeCode = async () => {
    if (busy) return;
    setBusy("code");
    try {
      const code = await withTimeout(generateAssignmentCode(item.id), 30_000, "Class code");
      await audit("class.code", `Made class code ${code} for ${item.subjectCode} ${item.cn}.`);
      toast.success(`New class code: ${code}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't make a class code.");
    } finally {
      setBusy("");
    }
  };

  const copyCode = async () => {
    if (!item.assignmentCode) return;
    try {
      await navigator.clipboard.writeText(item.assignmentCode);
      toast.success("Class code copied");
    } catch {
      toast.error("Couldn't copy. Select the code and copy it by hand.");
    }
  };

  const startDelete = async () => {
    try {
      setUsage(await getClassAttendanceUsage(item.id));
      setDeleteStep(1);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't check this class's attendance.");
    }
  };

  const confirmDelete = async () => {
    if (busy) return;
    setBusy("delete");
    try {
      const result = await withTimeout(deleteClass(item.id), 60_000, "Class deletion");
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      await audit(
        "class.delete",
        `Deleted class ${item.subjectCode} ${item.subjectName} ${item.cn} (${result.removedAttendanceRecords} records, ${result.removedAttendanceSessions} sessions removed).`,
      );
      toast.success("Class deleted");
      onClose();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't delete the class.");
    } finally {
      setBusy("");
    }
  };

  const codeState = codeStatusText(item.assignmentCodeStatus, !!item.instructorId);
  const codeUsable = item.assignmentCodeStatus === "active";

  return createPortal(
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label={`${item.subjectCode} class details`}>
      <button className="absolute inset-0 bg-[#1b1f3b]/40 backdrop-blur-[2px] motion-safe:animate-[fadeIn_.18s_ease-out]" onClick={() => !busy && onClose()} aria-label="Close" />
      <div className="relative flex h-full w-full max-w-[560px] flex-col overflow-hidden bg-[#f7f6f3] shadow-2xl motion-safe:animate-[slideInRight_.22s_ease-out]">
        <div className="relative shrink-0 bg-white px-6 pb-5 pt-6" style={{ boxShadow: `inset 0 4px 0 ${hue.ink}` }}>
          <button onClick={onClose} disabled={!!busy} className="absolute right-4 top-4 grid h-9 w-9 place-items-center rounded-full text-[#77736d] hover:bg-[#f2efe9]" aria-label="Close">
            <X size={18} />
          </button>
          <div className="flex items-start gap-4 pr-10">
            <SubjectMark code={item.subjectCode} size={52} />
            <div className="min-w-0">
              <p className="text-xs font-bold tabular-nums" style={{ color: hue.ink }}>{item.subjectCode}</p>
              <h2 className="mt-0.5 font-display text-xl font-extrabold leading-snug text-[#1b1f3b]">{item.subjectName || "Untitled subject"}</h2>
              <p className="mt-1 text-xs text-[#77736d]">{item.cn || "No class number"}</p>
            </div>
          </div>
          <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2">
            <WeekStrip day={item.day} hueKey={item.subjectCode} size="md" />
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1b1f3b]"><Clock size={14} className="text-[#a19c94]" />{timeRange(item.startTime, item.endTime)}</span>
          </div>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-6">
          <section className="rounded-2xl bg-white p-5">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-4 sm:grid-cols-3">
              <Fact label="School year" value={item.academicYear} />
              <Fact label="Semester" value={item.semester} />
              <Fact label="Year level" value={item.yearLevel} />
              <Fact label="Set" value={item.set} />
              <Fact label="Room" value={item.room} />
              <Fact label="Students" value={String(roster.length)} />
            </dl>
          </section>

          <section className="rounded-2xl bg-white p-5">
            <h3 className="flex items-center gap-2 font-display text-sm font-bold text-[#1b1f3b]"><UserRound size={16} className="text-[#a19c94]" /> Instructor</h3>
            {readOnly ? (
              item.instructorId ? (
                <div className="mt-4 flex items-center gap-3">
                  <Avatar person={instructor ?? { full_name: item.instructorName, username: null, email: null, avatar_url: null }} size={44} />
                  <div className="min-w-0 flex-1">
                    <strong className="block truncate text-sm text-[#1b1f3b]">{item.instructorName ?? (instructor ? displayName(instructor) : "Instructor")}</strong>
                    {instructor?.email && <span className="block truncate text-xs text-[#8c877f]">{instructor.email}</span>}
                  </div>
                </div>
              ) : (
                <p className="mt-3 text-xs text-[#8a5d12]">No instructor yet. The department head assigns one.</p>
              )
            ) : item.instructorId && !changing ? (
              <div className="mt-4 flex items-center gap-3">
                <Avatar person={instructor ?? { full_name: item.instructorName, username: null, email: null, avatar_url: null }} size={44} />
                <div className="min-w-0 flex-1">
                  <strong className="block truncate text-sm text-[#1b1f3b]">{item.instructorName ?? (instructor ? displayName(instructor) : "Instructor")}</strong>
                  {instructor?.email && <span className="block truncate text-xs text-[#8c877f]">{instructor.email}</span>}
                </div>
                <button onClick={() => setChanging(true)} disabled={!!busy} className="rounded-[10px] border border-[#e4e0d9] px-3 py-2 text-xs font-bold text-[#1b1f3b] hover:border-[#c9c3b9] disabled:opacity-50">Change</button>
                <button onClick={unassign} disabled={!!busy} className="rounded-lg px-3 py-2 text-xs font-bold text-[#b4533c] hover:bg-[#f9ece8] disabled:opacity-50">{busy === "assign" ? "Removing…" : "Remove"}</button>
              </div>
            ) : (
              <div className="mt-3">
                <p className="mb-3 text-xs text-[#77736d]">
                  Type the instructor's Gmail. Their photo and name appear so you can check it's the right person.
                </p>
                <PersonEmailLookup value={picked} onChange={setPicked} requireRole="instructor" label="Instructor — type a name or Gmail" disabled={!!busy} />
                <div className="mt-3 flex justify-end gap-2">
                  {item.instructorId && (
                    <button onClick={() => { setChanging(false); setPicked(null); }} className="rounded-lg px-3 py-2 text-xs font-bold text-[#77736d] hover:bg-[#f2efe9]">Cancel</button>
                  )}
                  <button
                    onClick={assign}
                    disabled={!picked || !!busy}
                    className="rounded-lg bg-[#1b1f3b] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#2c3263] disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {busy === "assign" ? "Assigning…" : picked ? `Assign ${displayName(picked).split(" ")[0]}` : "Assign instructor"}
                  </button>
                </div>
              </div>
            )}
          </section>

          {!readOnly && <section className="rounded-2xl bg-white p-5">
            <h3 className="flex items-center gap-2 font-display text-sm font-bold text-[#1b1f3b]"><KeyRound size={16} className="text-[#a19c94]" /> Class code</h3>
            <p className="mt-1 text-xs text-[#77736d]">
              Every class gets its own number code automatically. Give it to the instructor: they type it under Subject loads and the class becomes theirs.
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-dashed p-4" style={{ borderColor: codeUsable ? hue.ink : "#dcd7cf", background: codeUsable ? hue.wash : "#faf9f7" }}>
              <div className="min-w-0 flex-1">
                <strong
                  className={`block font-display text-2xl font-extrabold tracking-[0.12em] tabular-nums ${codeUsable ? "" : "text-[#a19c94] line-through decoration-1"}`}
                  style={codeUsable ? { color: hue.ink } : undefined}
                >
                  {item.assignmentCode ?? "— — —"}
                </strong>
                <span className="mt-1 block text-[11px] font-semibold" style={{ color: codeState.tone }}>{codeState.text}</span>
              </div>
              {codeUsable && (
                <button onClick={copyCode} className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-2 text-xs font-bold text-[#1b1f3b] shadow-sm hover:bg-[#fbfaf8]">
                  <Copy size={14} /> Copy
                </button>
              )}
              {!item.assignmentCode && (
                <button onClick={makeCode} disabled={!!busy} className="rounded-[10px] border border-[#e4e0d9] bg-white px-3 py-2 text-xs font-bold text-[#1b1f3b] hover:border-[#c9c3b9] disabled:opacity-50">
                  {busy === "code" ? "Getting…" : "Get code"}
                </button>
              )}
            </div>
            {item.instructorId && codeUsable && (
              <p className="mt-2 text-[11px] text-[#8c877f]">This class already has an instructor, so only they can use this code.</p>
            )}
          </section>}

          <section className="rounded-2xl bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="flex items-center gap-2 font-display text-sm font-bold text-[#1b1f3b]"><Users size={16} className="text-[#a19c94]" /> Students <span className="font-sans text-xs font-semibold text-[#a19c94]">{roster.length}</span></h3>
              {roster.length > 6 && (
                <label className="flex h-9 w-full items-center gap-2 rounded-lg bg-[#f7f6f3] px-3 text-[#a19c94] sm:w-56">
                  <Search size={14} />
                  <input value={studentQuery} onChange={(e) => setStudentQuery(e.target.value)} placeholder="Find a student" className="w-full bg-transparent text-xs text-[#1b1f3b] outline-none" />
                </label>
              )}
            </div>
            {roster.length === 0 ? (
              <p className="mt-3 text-xs text-[#8c877f]">No students enrolled. Import the class list to add them.</p>
            ) : (
              <ol className="mt-3 max-h-80 overflow-y-auto">
                {students.map((s, index) => (
                  <li key={s.id} className="flex items-center gap-3 border-b border-[#f3f0ea] py-2 last:border-0">
                    <span className="w-6 text-right text-[11px] tabular-nums text-[#b3aea6]">{index + 1}</span>
                    <span className="min-w-0 flex-1 truncate text-sm text-[#1b1f3b]">{s.name}</span>
                    <span className="text-[11px] tabular-nums text-[#8c877f]">{s.studentNumber}</span>
                  </li>
                ))}
                {students.length === 0 && <li className="py-4 text-center text-xs text-[#8c877f]">No student matches “{studentQuery}”.</li>}
              </ol>
            )}
          </section>

          {!readOnly && <section className="rounded-2xl border border-[#f1d9d2] bg-white p-5">
            {deleteStep === 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-[#77736d]">Delete this class and its roster.</p>
                <button onClick={startDelete} disabled={!!busy} className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold text-[#b4533c] hover:bg-[#f9ece8] disabled:opacity-50">
                  <Trash2 size={14} /> Delete class
                </button>
              </div>
            ) : (
              <div>
                <p className="text-sm font-bold text-[#1b1f3b]">Delete {item.subjectCode} {item.cn}?</p>
                <p className="mt-1 text-xs text-[#77736d]">
                  {usage && usage.total > 0
                    ? `This also removes ${usage.sessionCount} attendance ${usage.sessionCount === 1 ? "session" : "sessions"} and ${usage.recordCount} ${usage.recordCount === 1 ? "record" : "records"}. This can't be undone.`
                    : "No attendance has been taken for this class. This can't be undone."}
                </p>
                <div className="mt-3 flex justify-end gap-2">
                  <button onClick={() => setDeleteStep(0)} disabled={!!busy} className="rounded-lg px-3 py-2 text-xs font-bold text-[#77736d] hover:bg-[#f2efe9]">Keep class</button>
                  <button onClick={confirmDelete} disabled={!!busy} className="rounded-lg bg-[#b4533c] px-4 py-2 text-xs font-bold text-white hover:bg-[#9a4532] disabled:opacity-50">
                    {busy === "delete" ? "Deleting…" : "Delete for good"}
                  </button>
                </div>
              </div>
            )}
          </section>}
        </div>
      </div>
    </div>,
    document.body,
  );
}
