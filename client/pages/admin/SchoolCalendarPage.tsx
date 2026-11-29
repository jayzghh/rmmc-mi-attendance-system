import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CaretLeft, CaretRight, Trash } from "@phosphor-icons/react";
import GlyphHeader from "@/components/GlyphHeader";
import { GlyphCalendar } from "@/components/glyphs";
import { supabase } from "@/lib/supabase";
import { toKey, formatDay } from "@/lib/attendance-report";
import { useDepartmentList } from "@/lib/departments";
import {
  KIND_LABEL,
  SCHOOL_CALENDAR_QUERY_KEY,
  addSchoolDay,
  removeSchoolDay,
  useSchoolCalendar,
  validateSchoolDay,
  type SchoolDay,
  type SchoolDayKind,
} from "@/lib/school-calendar";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const KIND_TONE: Record<SchoolDayKind, { bg: string; fg: string }> = {
  holiday: { bg: "#e9eefc", fg: "#3241b8" },
  suspension: { bg: "#fff1dc", fg: "#8a5a00" },
};

function monthCells(year: number, month: number): Array<string | null> {
  const first = new Date(year, month, 1);
  const days = new Date(year, month + 1, 0).getDate();
  const cells: Array<string | null> = Array.from({ length: first.getDay() }, () => null);
  for (let d = 1; d <= days; d += 1) cells.push(toKey(new Date(year, month, d)));
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

/**
 * Super admin page: declare holidays and class suspensions for the whole
 * campus or one department. Scheduled classes on those days show "No class"
 * when nothing was recorded; recorded attendance is never changed.
 */
export default function SchoolCalendarPage() {
  const queryClient = useQueryClient();
  const calendar = useSchoolCalendar();
  const departments = useDepartmentList();
  const today = toKey(new Date());
  const [view, setView] = useState(() => {
    const d = new Date();
    return { year: d.getFullYear(), month: d.getMonth() };
  });
  const [form, setForm] = useState<{ day: string; kind: SchoolDayKind; title: string; scope: string }>({
    day: today,
    kind: "suspension",
    title: "",
    scope: "campus",
  });
  const [busy, setBusy] = useState(false);
  const [showPast, setShowPast] = useState(false);

  const entries = useMemo(() => [...(calendar.data ?? [])].sort((a, b) => a.day.localeCompare(b.day)), [calendar.data]);
  const deptName = useMemo(() => new Map(departments.map((d) => [d.id, d.name])), [departments]);
  const byDay = useMemo(() => {
    const m = new Map<string, SchoolDay[]>();
    for (const e of entries) m.set(e.day, [...(m.get(e.day) ?? []), e]);
    return m;
  }, [entries]);
  const upcoming = entries.filter((e) => e.day >= today);
  const past = entries.filter((e) => e.day < today).reverse();
  const problem = validateSchoolDay(form);
  const scopeLabel = (e: SchoolDay) => (e.departmentId ? deptName.get(e.departmentId) ?? "One department" : "Whole campus");

  const refresh = () => queryClient.invalidateQueries({ queryKey: SCHOOL_CALENDAR_QUERY_KEY });

  const add = async () => {
    if (problem || busy) return;
    setBusy(true);
    try {
      await addSchoolDay(supabase, {
        day: form.day,
        kind: form.kind,
        title: form.title,
        departmentId: form.scope === "campus" ? null : form.scope,
      });
      toast.success(`${KIND_LABEL[form.kind]} added for ${formatDay(form.day)}.`);
      setForm({ ...form, title: "" });
      await refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save the date.");
    } finally {
      setBusy(false);
    }
  };

  const remove = async (e: SchoolDay) => {
    if (busy) return;
    setBusy(true);
    try {
      await removeSchoolDay(supabase, e.id);
      toast.success(`Removed ${formatDay(e.day)}.`);
      await refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not remove the date.");
    } finally {
      setBusy(false);
    }
  };

  const card = "rounded-2xl border border-[#e7e4de] bg-white";
  const field = "mt-1.5 h-10 w-full rounded-[10px] border border-[#e4e0d9] bg-white px-3 text-sm outline-none focus:border-[#3f51c5]";
  const monthName = new Date(view.year, view.month, 1).toLocaleDateString(undefined, { month: "long", year: "numeric" });
  const shiftMonth = (by: number) => {
    const d = new Date(view.year, view.month + by, 1);
    setView({ year: d.getFullYear(), month: d.getMonth() });
  };

  const EntryRow = ({ e }: { e: SchoolDay }) => (
    <li className="flex items-center justify-between gap-3 px-5 py-3">
      <div className="min-w-0">
        <p className="text-sm font-semibold text-[#1b1f3b]">{formatDay(e.day)} · {e.title}</p>
        <p className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[#77736d]">
          <span className="rounded-full px-2 py-0.5 text-[10px] font-bold" style={{ background: KIND_TONE[e.kind].bg, color: KIND_TONE[e.kind].fg }}>{KIND_LABEL[e.kind]}</span>
          {scopeLabel(e)}
        </p>
      </div>
      <button onClick={() => void remove(e)} disabled={busy} aria-label={`Remove ${e.title}`} className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-[#9b2c2c] transition hover:bg-[#fdecea] disabled:opacity-40">
        <Trash size={16} />
      </button>
    </li>
  );

  return (
    <main className="p-5 sm:p-8">
      <GlyphHeader glyph={GlyphCalendar} accent="#7fb2ff" title="School Calendar">
        Holidays and class suspensions. On these days, classes with nothing recorded show as "No class" instead of "Not taken". Saved attendance is never changed.
      </GlyphHeader>

      {calendar.error ? (
        <div className={`${card} mt-6 p-5 text-sm`}>
          <p className="font-semibold text-[#9b2c2c]">Could not load the school calendar.</p>
          <p className="mt-1 text-xs text-[#77736d]">{calendar.error instanceof Error ? calendar.error.message : "Please check your connection."}</p>
          <button onClick={() => void calendar.refetch()} className="mt-3 h-9 rounded-[10px] bg-[#1b1f3b] px-4 text-xs font-bold text-white">Try again</button>
        </div>
      ) : (
        <div className="mt-6 grid gap-5 lg:grid-cols-[1.1fr_1fr]">
          {/* month view: click a day to fill in the form */}
          <section className={`${card} p-5`}>
            <div className="flex items-center justify-between">
              <b className="font-display text-lg text-[#1b1f3b]">{monthName}</b>
              <div className="flex gap-1">
                <button onClick={() => shiftMonth(-1)} aria-label="Previous month" className="grid h-9 w-9 place-items-center rounded-lg hover:bg-[#f4f2ee]"><CaretLeft size={16} /></button>
                <button onClick={() => shiftMonth(1)} aria-label="Next month" className="grid h-9 w-9 place-items-center rounded-lg hover:bg-[#f4f2ee]"><CaretRight size={16} /></button>
              </div>
            </div>
            <div className="mt-3 grid grid-cols-7 gap-1 text-center text-[11px] font-semibold text-[#8c877f]">
              {WEEKDAYS.map((w) => <span key={w}>{w}</span>)}
            </div>
            <div className="mt-1 grid grid-cols-7 gap-1">
              {monthCells(view.year, view.month).map((day, i) => {
                if (!day) return <span key={`x${i}`} />;
                const marks = byDay.get(day) ?? [];
                const mark = marks[0];
                const chosen = form.day === day;
                return (
                  <button
                    key={day}
                    onClick={() => setForm({ ...form, day })}
                    title={marks.map((m) => `${KIND_LABEL[m.kind]}: ${m.title} (${scopeLabel(m)})`).join("\n") || formatDay(day)}
                    className={`flex h-12 flex-col items-center justify-center rounded-lg text-sm transition ${chosen ? "ring-2 ring-[#3f51c5]" : "hover:bg-[#f4f2ee]"} ${day === today ? "font-extrabold" : ""}`}
                    style={mark ? { background: KIND_TONE[mark.kind].bg, color: KIND_TONE[mark.kind].fg } : undefined}
                  >
                    {Number(day.slice(8))}
                    {mark && <span className="text-[9px] font-bold leading-none">{mark.kind === "holiday" ? "Holiday" : "Suspended"}</span>}
                  </button>
                );
              })}
            </div>
            <p className="mt-3 text-[11px] text-[#8c877f]">Click a day to choose it, then fill in the form.</p>
          </section>

          <div className="space-y-5">
            <section className={`${card} p-5`}>
              <b className="text-sm text-[#1b1f3b]">Add a day</b>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <label className="text-xs font-semibold text-[#4b4a46]">Date
                  <input type="date" value={form.day} onChange={(e) => setForm({ ...form, day: e.target.value })} className={field} />
                </label>
                <label className="text-xs font-semibold text-[#4b4a46]">Type
                  <select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as SchoolDayKind })} className={field}>
                    <option value="suspension">Class suspension</option>
                    <option value="holiday">Holiday</option>
                  </select>
                </label>
                <label className="text-xs font-semibold text-[#4b4a46] sm:col-span-2">Reason
                  <input value={form.title} maxLength={80} placeholder="e.g. Typhoon suspension, Bonifacio Day" onChange={(e) => setForm({ ...form, title: e.target.value })} className={field} />
                </label>
                <label className="text-xs font-semibold text-[#4b4a46] sm:col-span-2">Applies to
                  <select value={form.scope} onChange={(e) => setForm({ ...form, scope: e.target.value })} className={field}>
                    <option value="campus">Whole campus</option>
                    {departments.map((d) => <option key={d.id} value={d.id}>{d.name} only</option>)}
                  </select>
                </label>
              </div>
              <div className="mt-4 flex items-center justify-between gap-3">
                <span className="text-[11px] text-[#8c877f]">{form.title && problem ? problem : "Everyone sees it right away."}</span>
                <button onClick={() => void add()} disabled={!!problem || busy} className="h-10 rounded-[10px] bg-[#1b1f3b] px-5 text-xs font-bold text-white disabled:opacity-40">
                  {busy ? "Saving…" : "Add to calendar"}
                </button>
              </div>
            </section>

            <section className={card}>
              <p className="px-5 pt-4 text-sm font-bold text-[#1b1f3b]">Coming up</p>
              {calendar.isLoading ? (
                <p className="px-5 py-6 text-sm text-[#8c877f]">Loading…</p>
              ) : upcoming.length === 0 ? (
                <p className="px-5 py-6 text-sm text-[#8c877f]">No holidays or suspensions coming up.</p>
              ) : (
                <ul className="mt-1 divide-y divide-[#f1eee9]">{upcoming.map((e) => <EntryRow key={e.id} e={e} />)}</ul>
              )}
              {past.length > 0 && (
                <div className="border-t border-[#f1eee9] px-5 py-3">
                  <button onClick={() => setShowPast((v) => !v)} className="text-xs font-bold text-[#3f51c5]">
                    {showPast ? "Hide past days" : `Show past days (${past.length})`}
                  </button>
                </div>
              )}
              {showPast && <ul className="divide-y divide-[#f1eee9] border-t border-[#f1eee9]">{past.map((e) => <EntryRow key={e.id} e={e} />)}</ul>}
            </section>
          </div>
        </div>
      )}
    </main>
  );
}
