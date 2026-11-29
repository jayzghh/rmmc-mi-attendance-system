import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { fetchSchoolPolicy, saveSchoolPolicy, validatePolicy, type SchoolPolicy } from "@/lib/school-policy";

export const SCHOOL_POLICY_QUERY_KEY = ["school-policy"] as const;

/**
 * The school's attendance rules. The super admin edits them; everyone else
 * sees them read-only ("Set by the school"). Saved in the database, so the
 * same rules apply in every department and on every device.
 */
export default function SchoolPolicyPanel({ canEdit, userId }: { canEdit: boolean; userId: string | null }) {
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: SCHOOL_POLICY_QUERY_KEY, queryFn: () => fetchSchoolPolicy() });
  const [form, setForm] = useState({ maxAbsences: "", maxConsecutive: "", targetRate: "" });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!query.data) return;
    setForm({
      maxAbsences: String(query.data.maxAbsences),
      maxConsecutive: String(query.data.maxConsecutive),
      targetRate: String(query.data.targetRate),
    });
  }, [query.data]);

  const card = "rounded-2xl border border-[#e7e4de] bg-white p-5";
  const field = "mt-1.5 h-10 w-full rounded-[10px] border border-[#e4e0d9] bg-white px-3 text-sm outline-none focus:border-[#3f51c5]";
  const fixed = "mt-1.5 block font-display text-xl font-extrabold text-[#1b1f3b]";

  if (query.isLoading) {
    return <div className={`${card} text-sm text-[#77736d]`}>Loading the school policy…</div>;
  }
  if (query.error || !query.data) {
    return (
      <div className={`${card} text-sm`}>
        <p className="font-semibold text-[#9b2c2c]">Could not load the school policy.</p>
        <p className="mt-1 text-xs text-[#77736d]">{query.error instanceof Error ? query.error.message : "Please check your connection."}</p>
        <button onClick={() => void query.refetch()} className="mt-3 h-9 rounded-[10px] bg-[#1b1f3b] px-4 text-xs font-bold text-white">Try again</button>
      </div>
    );
  }

  const values = {
    maxAbsences: Number(form.maxAbsences),
    maxConsecutive: Number(form.maxConsecutive),
    targetRate: Number(form.targetRate),
  };
  const problem = validatePolicy(values);
  const changed =
    values.maxAbsences !== query.data.maxAbsences ||
    values.maxConsecutive !== query.data.maxConsecutive ||
    values.targetRate !== query.data.targetRate;

  const save = async () => {
    if (!canEdit || problem || !changed || saving) return;
    setSaving(true);
    try {
      const saved: SchoolPolicy = await saveSchoolPolicy(supabase, values, userId);
      queryClient.setQueryData(SCHOOL_POLICY_QUERY_KEY, saved);
      toast.success("School policy saved. It now applies to every department.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save the school policy.");
    } finally {
      setSaving(false);
    }
  };

  const updated = query.data.updatedAt
    ? new Date(query.data.updatedAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })
    : null;

  return (
    <div className="space-y-4">
      {!canEdit && (
        <p className="rounded-xl bg-[#eef1fb] px-4 py-3 text-xs leading-5 text-[#33408f]">
          <b>Set by the school.</b> These rules are the same for every department. Only the super admin can change them.
        </p>
      )}
      <div className={card}>
        <b className="text-sm text-[#1b1f3b]">Absence limit (per subject)</b>
        <p className="mt-1 text-xs leading-5 text-[#77736d]">
          A student who reaches either limit in a subject is shown as <b>Reached limit</b> (may be dropped). One absence before it is a <b>Warning</b>.
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="text-xs font-semibold text-[#4b4a46]">Total absences
            {canEdit ? <input type="number" min={1} max={20} value={form.maxAbsences} onChange={(e) => setForm({ ...form, maxAbsences: e.target.value })} className={field} /> : <span className={fixed}>{query.data.maxAbsences} absences</span>}
          </label>
          <label className="text-xs font-semibold text-[#4b4a46]">Absences in a row
            {canEdit ? <input type="number" min={1} max={20} value={form.maxConsecutive} onChange={(e) => setForm({ ...form, maxConsecutive: e.target.value })} className={field} /> : <span className={fixed}>{query.data.maxConsecutive} in a row</span>}
          </label>
        </div>
      </div>
      <div className={card}>
        <b className="text-sm text-[#1b1f3b]">Attendance target</b>
        <p className="mt-1 text-xs text-[#77736d]">Rates below this are highlighted on the dashboard and analytics pages.</p>
        <label className="mt-3 block max-w-[200px] text-xs font-semibold text-[#4b4a46]">Target rate (%)
          {canEdit ? <input type="number" min={1} max={100} value={form.targetRate} onChange={(e) => setForm({ ...form, targetRate: e.target.value })} className={field} /> : <span className={fixed}>{query.data.targetRate}%</span>}
        </label>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[11px] text-[#8c877f]">
          {updated ? `Last changed ${updated}.` : "Using the school's default rules."} Late counts as attended.
        </p>
        {canEdit && (
          <div className="flex items-center gap-3">
            {problem && changed && <span className="text-[11px] font-semibold text-[#9b2c2c]">{problem}</span>}
            <button onClick={() => void save()} disabled={!!problem || !changed || saving} className="h-10 rounded-[10px] bg-[#1b1f3b] px-5 text-xs font-bold text-white disabled:opacity-40">
              {saving ? "Saving…" : "Save for the whole school"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
