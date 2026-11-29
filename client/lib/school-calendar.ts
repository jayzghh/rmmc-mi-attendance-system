/**
 * School Calendar: holidays and class suspensions declared by the super admin,
 * for the whole campus (departmentId = null) or for one department.
 *
 * Effect: a class scheduled on such a day with NO attendance recorded shows
 * as "No class" (with the reason) instead of "Not taken". Attendance that was
 * recorded is never changed, so a class that met anyway keeps its records.
 * Table: `school_calendar` (database/supabase-school-policy-calendar-migration.sql).
 */
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";

export type SchoolDayKind = "holiday" | "suspension";

export type SchoolDay = {
  id: string;
  /** YYYY-MM-DD */
  day: string;
  kind: SchoolDayKind;
  title: string;
  /** null = whole campus */
  departmentId: string | null;
};

export type Closure = { kind: SchoolDayKind; title: string };
/** (class department, date) -> the reason there is no class that day, or null. */
export type ClosedOn = (departmentId: string | null | undefined, date: string) => Closure | null;

export const SCHOOL_CALENDAR_QUERY_KEY = ["school-calendar"] as const;
export const KIND_LABEL: Record<SchoolDayKind, string> = { holiday: "Holiday", suspension: "Class suspension" };

type Row = { id: string; day: string; kind: string; title: string; department_id: string | null };
type CalendarClient = typeof supabase;

function fromRow(r: Row): SchoolDay {
  return {
    id: r.id,
    day: String(r.day).slice(0, 10),
    kind: r.kind === "suspension" ? "suspension" : "holiday",
    title: r.title,
    departmentId: r.department_id ?? null,
  };
}

/** Pure: build a fast lookup. A campus-wide entry wins over a department one. */
export function buildClosedOn(entries: SchoolDay[]): ClosedOn {
  const campus = new Map<string, Closure>();
  const byDept = new Map<string, Closure>();
  for (const e of entries) {
    const c = { kind: e.kind, title: e.title };
    if (e.departmentId === null) campus.set(e.day, c);
    else byDept.set(`${e.departmentId}|${e.day}`, c);
  }
  return (departmentId, date) => campus.get(date) ?? (departmentId ? byDept.get(`${departmentId}|${date}`) ?? null : null);
}

/** Plain-language problem with a new entry, or "" when it can be saved. */
export function validateSchoolDay(input: { day: string; title: string }): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.day)) return "Choose a date.";
  const t = input.title.trim();
  if (t.length < 2) return "Add a short reason, e.g. \"Typhoon suspension\".";
  if (t.length > 80) return "Keep the reason under 80 characters.";
  return "";
}

export async function fetchSchoolCalendar(client: CalendarClient = supabase): Promise<SchoolDay[]> {
  const { data, error } = await client
    .from("school_calendar")
    .select("id,day,kind,title,department_id")
    .order("day", { ascending: true });
  if (error) throw new Error(error.message || "Could not load the school calendar.");
  return ((data ?? []) as Row[]).map(fromRow);
}

/** Super admin only (enforced by the database). */
export async function addSchoolDay(
  client: CalendarClient,
  input: { day: string; kind: SchoolDayKind; title: string; departmentId: string | null },
): Promise<SchoolDay> {
  const problem = validateSchoolDay(input);
  if (problem) throw new Error(problem);
  const { data, error } = await client
    .from("school_calendar")
    .insert({ day: input.day, kind: input.kind, title: input.title.trim(), department_id: input.departmentId })
    .select("id,day,kind,title,department_id")
    .single();
  if (error) {
    const code = String((error as { code?: string }).code ?? "");
    if (code === "23505") throw new Error("That date already has an entry for the same scope. Remove it first to change it.");
    if (code === "42501") throw new Error("Only the super admin can change the school calendar.");
    throw new Error(error.message || "Could not save the date.");
  }
  return fromRow(data as Row);
}

export async function removeSchoolDay(client: CalendarClient, id: string): Promise<void> {
  const { error } = await client.from("school_calendar").delete().eq("id", id);
  if (error) throw new Error(error.message || "Could not remove the date.");
}

/** Everyone signed in can read the calendar. Errors are left to the caller. */
export function useSchoolCalendar() {
  return useQuery({ queryKey: SCHOOL_CALENDAR_QUERY_KEY, queryFn: () => fetchSchoolCalendar(), staleTime: 5 * 60 * 1000 });
}

/** Lookup for pages that only need "is there class?"; never blocks the page. */
export function useClosedOn(): ClosedOn {
  const { data } = useSchoolCalendar();
  return useMemo(() => buildClosedOn(data ?? []), [data]);
}
