import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { Clock, KeyRound, Search, Users, X, Building2 } from "@/components/icons";
import { GlyphClipboard } from "@/components/glyphs";
import { setPendingClass } from "@/lib/pending-class";
import { EmptyState, SubjectMark, WeekStrip, hueFor, meetingDays, timeRange } from "@/components/academy/ui";
import type { ClassOffering } from "@/lib/class-offerings";

export type LoadStudent = { id: string; studentId: string; studentName: string };

type Props = {
  loads: ClassOffering[];
  rosterOf: (classId: string) => LoadStudent[];
  query: string;
  /** Redeem a class code. Resolves with a user-facing message. */
  onRedeem: (code: string) => Promise<{ ok: boolean; message: string }>;
};

const DAYS = [
  { key: "mon", label: "Monday" },
  { key: "tue", label: "Tuesday" },
  { key: "wed", label: "Wednesday" },
  { key: "thu", label: "Thursday" },
  { key: "fri", label: "Friday" },
  { key: "sat", label: "Saturday" },
] as const;

const TODAY_KEY = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"][new Date().getDay()];

function startMinutes(value: string): number {
  const m = /^(\d{1,2}):(\d{2})/.exec(value || "");
  return m ? Number(m[1]) * 60 + Number(m[2]) : 24 * 60;
}

/** Instructor: my classes laid out as a week, plus a box to add a class with a code. */
export default function SubjectLoads({ loads, rosterOf, query, onRedeem }: Props) {
  const navigate = useNavigate();
  const [code, setCode] = useState("");
  const [codeError, setCodeError] = useState("");
  const [redeeming, setRedeeming] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return loads;
    return loads.filter((c) =>
      [c.subjectCode, c.subjectName, c.cn, c.yearLevel, c.set, c.room, c.day].join(" ").toLowerCase().includes(q),
    );
  }, [loads, query]);

  const byDay = useMemo(() => {
    const map = new Map<string, ClassOffering[]>();
    const unscheduled: ClassOffering[] = [];
    for (const c of filtered) {
      const days = meetingDays(c.day);
      if (days.size === 0) unscheduled.push(c);
      for (const d of days) map.set(d, [...(map.get(d) ?? []), c]);
    }
    for (const list of map.values()) list.sort((a, b) => startMinutes(a.startTime) - startMinutes(b.startTime));
    return { map, unscheduled };
  }, [filtered]);

  const totalStudents = useMemo(() => loads.reduce((sum, c) => sum + (rosterOf(c.id).length || c.studentIds.length), 0), [loads, rosterOf]);

  const redeem = async (event: React.FormEvent) => {
    event.preventDefault();
    const clean = code.trim().toUpperCase();
    if (!clean || redeeming) return;
    setRedeeming(true);
    setCodeError("");
    try {
      const result = await onRedeem(clean);
      if (result.ok) setCode("");
      else setCodeError(result.message);
    } finally {
      setRedeeming(false);
    }
  };

  const open = openId ? loads.find((c) => c.id === openId) ?? null : null;
  // Picking a class here also selects it in Take attendance.
  const openClass = (id: string) => {
    setOpenId(id);
    setPendingClass(id);
  };
  const daysWithClasses = DAYS.filter((d) => (byDay.map.get(d.key) ?? []).length > 0);

  return (
    <main className="px-4 py-6 sm:px-8 sm:py-8">
      <div className="mx-auto max-w-6xl">
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-end">
          <div className="min-w-0">
            <h1 className="font-display text-[26px] font-extrabold leading-tight tracking-tight text-[#1b1f3b] sm:text-[30px]">Subject loads</h1>
            <p className="mt-1 max-w-xl text-sm text-[#77736d]">
              {loads.length === 0
                ? "You don't have any classes yet. Enter the class code from your admin to add one."
                : `You teach ${loads.length} ${loads.length === 1 ? "class" : "classes"} with ${totalStudents} students this term.`}
            </p>
          </div>
          <form onSubmit={redeem} className="rounded-2xl bg-white p-3 ring-1 ring-[#e8e4dd]">
            <label htmlFor="class-code" className="flex items-center gap-2 px-1 text-xs font-bold text-[#1b1f3b]">
              <KeyRound size={15} className="text-[#a19c94]" /> Add a class with a code
            </label>
            <div className="mt-2 flex gap-2">
              <input
                id="class-code"
                value={code}
                onChange={(e) => { setCode(e.target.value.replace(/\D/g, "").slice(0, 8)); setCodeError(""); }}
                placeholder="8-digit code"
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={8}
                autoComplete="off"
                spellCheck={false}
                className="h-10 min-w-0 flex-1 rounded-[10px] bg-[#f7f6f3] px-3 font-display text-sm font-bold tracking-[0.14em] text-[#1b1f3b] outline-none ring-1 ring-transparent placeholder:font-sans placeholder:font-normal placeholder:tracking-normal placeholder:text-[#b3aea6] focus:ring-[#3f51c5]"
              />
              <button type="submit" disabled={!code.trim() || redeeming} className="h-10 rounded-[10px] bg-[#1b1f3b] px-4 text-xs font-bold text-white transition hover:bg-[#2c3263] disabled:opacity-40">
                {redeeming ? "Adding…" : "Add class"}
              </button>
            </div>
            {codeError && <p role="alert" className="mt-2 rounded-lg bg-[#f9ece8] px-3 py-2 text-[11px] font-semibold text-[#9a4532]">{codeError}</p>}
          </form>
        </div>

        <div className="mt-7">
          {loads.length === 0 ? (
            <EmptyState
              title="No classes yet"
              body="Your admin can assign you to a class using your Gmail, or give you a class code. Type the code in the box above and the class appears here."
            />
          ) : filtered.length === 0 ? (
            <EmptyState title="Nothing matches your search" body="Try the subject code, class number or room." />
          ) : (
            <>
              <div className="hidden gap-3 lg:grid lg:grid-cols-6">
                {DAYS.map((d) => {
                  const list = byDay.map.get(d.key) ?? [];
                  const isToday = d.key === TODAY_KEY;
                  return (
                    <section key={d.key} className={`min-h-[180px] rounded-2xl p-2 ${isToday ? "bg-[#eef0fc]" : "bg-[#f1efeb]/70"}`}>
                      <h2 className={`px-2 pb-2 pt-1 text-xs font-bold ${isToday ? "text-[#3f51c5]" : "text-[#77736d]"}`}>
                        {d.label}{isToday && <span className="ml-1.5 font-semibold">today</span>}
                      </h2>
                      <div className="space-y-2">
                        {list.map((c) => <WeekBlock key={c.id + d.key} item={c} onOpen={() => openClass(c.id)} />)}
                        {list.length === 0 && <p className="px-2 py-3 text-[11px] text-[#b3aea6]">Free</p>}
                      </div>
                    </section>
                  );
                })}
              </div>

              <div className="space-y-5 lg:hidden">
                {daysWithClasses.map((d) => (
                  <section key={d.key}>
                    <h2 className={`mb-2 text-xs font-bold ${d.key === TODAY_KEY ? "text-[#3f51c5]" : "text-[#77736d]"}`}>
                      {d.label}{d.key === TODAY_KEY && " (today)"}
                    </h2>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {(byDay.map.get(d.key) ?? []).map((c) => <WeekBlock key={c.id + d.key} item={c} onOpen={() => openClass(c.id)} />)}
                    </div>
                  </section>
                ))}
              </div>

              {byDay.unscheduled.length > 0 && (
                <section className="mt-6">
                  <h2 className="mb-2 text-xs font-bold text-[#77736d]">No meeting day set</h2>
                  <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                    {byDay.unscheduled.map((c) => <WeekBlock key={c.id} item={c} onOpen={() => openClass(c.id)} />)}
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      </div>

      {open && (
        <LoadPanel
          item={open}
          students={rosterOf(open.id)}
          onClose={() => setOpenId(null)}
          onTake={() => {
            setPendingClass(open.id);
            navigate("/instructor/attendance");
          }}
        />
      )}
    </main>
  );
}

function WeekBlock({ item, onOpen }: { item: ClassOffering; onOpen: () => void }) {
  const hue = hueFor(item.subjectCode);
  return (
    <button
      onClick={onOpen}
      className="relative block w-full overflow-hidden rounded-xl bg-white p-3 pl-4 text-left ring-1 ring-[#e8e4dd] transition hover:ring-[#c9c3b9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3f51c5]"
    >
      <span aria-hidden className="absolute inset-y-0 left-0 w-[3px]" style={{ background: hue.ink }} />
      <span className="block text-[11px] font-bold tabular-nums" style={{ color: hue.ink }}>{timeRange(item.startTime, item.endTime)}</span>
      <strong className="mt-1 block truncate text-sm text-[#1b1f3b]">{item.subjectCode}</strong>
      <span className="block truncate text-xs text-[#77736d]">{item.subjectName}</span>
      <span className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-[#8c877f]">
        <span>{item.room || "No room"}</span>
        <span>{[item.yearLevel, item.set ? `Set ${item.set}` : ""].filter(Boolean).join(" ")}</span>
      </span>
    </button>
  );
}

function LoadPanel({ item, students, onClose, onTake }: { item: ClassOffering; students: LoadStudent[]; onClose: () => void; onTake: () => void }) {
  const hue = hueFor(item.subjectCode);
  const [q, setQ] = useState("");
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = previous; };
  }, [onClose]);
  const list = useMemo(() => {
    const sorted = [...students].sort((a, b) => a.studentName.localeCompare(b.studentName));
    const t = q.trim().toLowerCase();
    return t ? sorted.filter((s) => `${s.studentId} ${s.studentName}`.toLowerCase().includes(t)) : sorted;
  }, [students, q]);

  return createPortal(
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label={`${item.subjectCode} details`}>
      <button className="absolute inset-0 bg-[#1b1f3b]/40 backdrop-blur-[2px] motion-safe:animate-[fadeIn_.18s_ease-out]" onClick={onClose} aria-label="Close" />
      <div className="relative flex h-full w-full max-w-[520px] flex-col bg-[#f7f6f3] shadow-2xl motion-safe:animate-[slideInRight_.22s_ease-out]">
        <div className="relative bg-white px-6 pb-5 pt-6" style={{ boxShadow: `inset 0 4px 0 ${hue.ink}` }}>
          <button onClick={onClose} className="absolute right-4 top-4 grid h-9 w-9 place-items-center rounded-full text-[#77736d] hover:bg-[#f2efe9]" aria-label="Close"><X size={18} /></button>
          <div className="flex items-start gap-4 pr-10">
            <SubjectMark code={item.subjectCode} size={52} />
            <div className="min-w-0">
              <p className="text-xs font-bold" style={{ color: hue.ink }}>{item.subjectCode}</p>
              <h2 className="mt-0.5 font-display text-xl font-extrabold leading-snug text-[#1b1f3b]">{item.subjectName}</h2>
              <p className="mt-1 text-xs text-[#77736d]">{[item.cn, item.academicYear, item.semester].filter(Boolean).join(", ")}</p>
            </div>
          </div>
          <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs font-semibold text-[#1b1f3b]">
            <WeekStrip day={item.day} hueKey={item.subjectCode} size="md" />
            <span className="inline-flex items-center gap-1.5"><Clock size={14} className="text-[#a19c94]" />{timeRange(item.startTime, item.endTime)}</span>
            <span className="inline-flex items-center gap-1.5"><Building2 size={14} className="text-[#a19c94]" />{item.room || "No room"}</span>
          </div>
          <div className="mt-5 flex flex-wrap gap-2">
            <button onClick={onTake} className="inline-flex items-center gap-2 rounded-xl bg-[#1b1f3b] px-4 py-2.5 text-xs font-bold text-white transition hover:bg-[#2c3263] motion-safe:active:scale-[0.97]">
              <GlyphClipboard size={18} color="#ffffff" tint="#f2b632" /> Take attendance for this class
            </button>
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
          <section className="rounded-2xl bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="flex items-center gap-2 font-display text-sm font-bold text-[#1b1f3b]"><Users size={16} className="text-[#a19c94]" /> Students <span className="font-sans text-xs text-[#a19c94]">{students.length}</span></h3>
              {students.length > 6 && (
                <label className="flex h-9 w-full items-center gap-2 rounded-lg bg-[#f7f6f3] px-3 text-[#a19c94] sm:w-52">
                  <Search size={14} />
                  <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a student" className="w-full bg-transparent text-xs text-[#1b1f3b] outline-none" />
                </label>
              )}
            </div>
            {students.length === 0 ? (
              <p className="mt-3 text-xs text-[#8c877f]">No students enrolled yet. Your admin adds them from the class list.</p>
            ) : (
              <ol className="mt-3">
                {list.map((s, i) => (
                  <li key={s.id} className="flex items-center gap-3 border-b border-[#f3f0ea] py-2 last:border-0">
                    <span className="w-6 text-right text-[11px] tabular-nums text-[#b3aea6]">{i + 1}</span>
                    <span className="min-w-0 flex-1 truncate text-sm text-[#1b1f3b]">{s.studentName}</span>
                    <span className="text-[11px] tabular-nums text-[#8c877f]">{s.studentId}</span>
                  </li>
                ))}
              </ol>
            )}
          </section>
          <p className="mt-4 px-1 text-[11px] text-[#8c877f]">Class details are set by your admin. Ask them if something here is wrong.</p>
        </div>
      </div>
    </div>,
    document.body,
  );
}
