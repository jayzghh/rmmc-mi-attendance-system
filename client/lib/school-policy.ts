/**
 * School Policy: the school's attendance rules, stored ONCE in the database
 * (table `school_policy`, one row) so every department, report and dashboard
 * uses the same numbers. Only the top admin (super admin) can change it.
 *
 * The rest of the app already reads the rules synchronously
 * (readAbsenceRules / the target threshold key). To keep those readers as
 * they are, the database values are copied into that local cache whenever
 * someone signs in and after the super admin saves (applySchoolPolicyLocally).
 * If the database can't be reached, the last cached values (or the defaults)
 * stay in use.
 */
import { useEffect } from "react";
import { supabase } from "@/lib/supabase";
import { DEFAULT_ABSENCE_RULES, saveAbsenceRules } from "@/lib/attendance-report";
import { attendanceThresholdKey, defaultAttendanceThreshold } from "@/lib/admin-data";

export type SchoolPolicy = {
  maxAbsences: number;
  maxConsecutive: number;
  /** Attendance target in percent. */
  targetRate: number;
  updatedAt: string | null;
};

export const DEFAULT_SCHOOL_POLICY: SchoolPolicy = {
  maxAbsences: DEFAULT_ABSENCE_RULES.maxAbsences,
  maxConsecutive: DEFAULT_ABSENCE_RULES.maxConsecutive,
  targetRate: defaultAttendanceThreshold,
  updatedAt: null,
};

export const POLICY_LIMITS = { min: 1, maxCount: 20, maxRate: 100 } as const;

type Row = { max_absences: number; max_consecutive: number; target_rate: number; updated_at: string | null };
type PolicyClient = typeof supabase;

function fromRow(row: Row | null | undefined): SchoolPolicy {
  if (!row) return { ...DEFAULT_SCHOOL_POLICY };
  return {
    maxAbsences: Number(row.max_absences) || DEFAULT_SCHOOL_POLICY.maxAbsences,
    maxConsecutive: Number(row.max_consecutive) || DEFAULT_SCHOOL_POLICY.maxConsecutive,
    targetRate: Number(row.target_rate) || DEFAULT_SCHOOL_POLICY.targetRate,
    updatedAt: row.updated_at ?? null,
  };
}

/** Plain-language problem with the values, or "" when they can be saved. */
export function validatePolicy(p: Pick<SchoolPolicy, "maxAbsences" | "maxConsecutive" | "targetRate">): string {
  const whole = (n: number, max: number) => Number.isInteger(n) && n >= POLICY_LIMITS.min && n <= max;
  if (!whole(p.maxAbsences, POLICY_LIMITS.maxCount)) return `Total absences must be a whole number from 1 to ${POLICY_LIMITS.maxCount}.`;
  if (!whole(p.maxConsecutive, POLICY_LIMITS.maxCount)) return `Absences in a row must be a whole number from 1 to ${POLICY_LIMITS.maxCount}.`;
  if (p.maxConsecutive > p.maxAbsences) return "Absences in a row can't be more than the total absence limit.";
  if (!whole(p.targetRate, POLICY_LIMITS.maxRate)) return "Target rate must be a whole number from 1 to 100.";
  return "";
}

export async function fetchSchoolPolicy(client: PolicyClient = supabase): Promise<SchoolPolicy> {
  const { data, error } = await client
    .from("school_policy")
    .select("max_absences,max_consecutive,target_rate,updated_at")
    .eq("id", 1)
    .maybeSingle();
  if (error) throw new Error(error.message || "Could not load the school policy.");
  return fromRow(data as Row | null);
}

/** Super admin only (enforced by the database). Returns the saved values. */
export async function saveSchoolPolicy(
  client: PolicyClient,
  policy: Pick<SchoolPolicy, "maxAbsences" | "maxConsecutive" | "targetRate">,
  userId: string | null,
): Promise<SchoolPolicy> {
  const problem = validatePolicy(policy);
  if (problem) throw new Error(problem);
  const { data, error } = await client
    .from("school_policy")
    .update({
      max_absences: policy.maxAbsences,
      max_consecutive: policy.maxConsecutive,
      target_rate: policy.targetRate,
      updated_by: userId,
      updated_at: new Date().toISOString(),
    })
    .eq("id", 1)
    .select("max_absences,max_consecutive,target_rate,updated_at")
    .maybeSingle();
  if (error) throw new Error(error.message || "Could not save the school policy.");
  // RLS turns a non-super-admin update into "0 rows" rather than an error.
  if (!data) throw new Error("Only the super admin can change the school policy.");
  const saved = fromRow(data as Row);
  applySchoolPolicyLocally(saved);
  return saved;
}

/** Copy the school's rules into the cache every page already reads. */
export function applySchoolPolicyLocally(policy: SchoolPolicy): void {
  saveAbsenceRules({ maxAbsences: policy.maxAbsences, maxConsecutive: policy.maxConsecutive });
  try {
    localStorage.setItem(attendanceThresholdKey, String(policy.targetRate));
  } catch {
    /* storage unavailable: pages fall back to the default target */
  }
}

/** Load the policy once a user is signed in, and again when they come back to the tab. */
export function useSchoolPolicySync(userId: string | null | undefined): void {
  useEffect(() => {
    if (!userId) return;
    let alive = true;
    let last = 0;
    const sync = () => {
      const now = Date.now();
      if (now - last < 5 * 60 * 1000) return;
      last = now;
      fetchSchoolPolicy()
        .then((p) => {
          if (alive) applySchoolPolicyLocally(p);
        })
        .catch(() => {
          last = 0; // try again next time; cached values stay in use
        });
    };
    sync();
    const onFocus = () => sync();
    window.addEventListener("focus", onFocus);
    return () => {
      alive = false;
      window.removeEventListener("focus", onFocus);
    };
  }, [userId]);
}
