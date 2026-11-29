import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth";
import { SCALE, fetchAnswers, fetchQuestions, saveMyAnswers, splitQuestion } from "@/lib/evaluation";

/** True once the signed-in person has submitted the evaluation. null while loading. */
export function useEvaluationDone(): boolean | null {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const answers = useQuery({ queryKey: ["evaluation", "answers"], queryFn: () => fetchAnswers(), enabled: !!userId, staleTime: 30_000 });
  if (!userId || answers.isLoading || answers.error) return null;
  return (answers.data ?? []).some((a) => a.user_id === userId);
}

/** The signed-in person rates the system once. After submitting, the form is replaced by a thank-you note. */
export default function EvaluationForm({ compact = false }: { compact?: boolean }) {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const queryClient = useQueryClient();
  const questions = useQuery({ queryKey: ["evaluation", "questions"], queryFn: () => fetchQuestions(), staleTime: 300_000 });
  const answers = useQuery({ queryKey: ["evaluation", "answers"], queryFn: () => fetchAnswers(), enabled: !!userId, staleTime: 30_000 });
  const mine = useMemo(() => (answers.data ?? []).filter((a) => a.user_id === userId), [answers.data, userId]);
  const [ratings, setRatings] = useState<Record<string, number>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const next: Record<string, number> = {};
    for (const a of mine) {
      const n = Number(a.answer);
      if (n >= 1 && n <= 5) next[a.question_id] = n;
    }
    setRatings(next);
  }, [mine]);

  const list = questions.data ?? [];
  const answered = list.filter((q) => ratings[q.id]).length;
  const lastSaved = mine.reduce<string | null>((acc, a) => (a.updated_at && (!acc || a.updated_at > acc) ? a.updated_at : acc), null);

  const save = async () => {
    if (!userId || saving) return;
    if (answered < list.length) {
      toast.error(`Rate all ${list.length} items first (${list.length - answered} left).`);
      return;
    }
    setSaving(true);
    try {
      await saveMyAnswers(userId, ratings);
      await queryClient.invalidateQueries({ queryKey: ["evaluation", "answers"] });
      toast.success("Thank you! Your evaluation was submitted.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't save your answers.");
    } finally {
      setSaving(false);
    }
  };

  if (questions.isLoading || answers.isLoading) return <p className="py-8 text-center text-xs text-[#8c877f]">Loading the evaluation…</p>;
  if (questions.error || answers.error) {
    return (
      <div className="rounded-xl bg-[#f9ece8] p-4 text-xs text-[#9a4532]">
        {(questions.error ?? answers.error) instanceof Error ? (questions.error ?? answers.error)!.message : "Couldn't load the evaluation."}{" "}
        <button className="font-bold underline" onClick={() => { void questions.refetch(); void answers.refetch(); }}>Try again</button>
      </div>
    );
  }
  if (list.length === 0) return <p className="text-xs text-[#8c877f]">No evaluation questions have been set up yet.</p>;
  if (mine.length > 0 && !saving) {
    return (
      <div className="rounded-xl bg-[#eef7f1] p-5 text-sm text-[#1f5136]">
        <p className="font-display text-base font-bold text-[#174a2e]">Thank you — your evaluation was submitted.</p>
        <p className="mt-1 text-xs leading-5 text-[#2f6b48]">
          You rated all {list.length} items{lastSaved ? ` on ${new Date(lastSaved).toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" })}` : ""}. Each person answers once, so there is nothing more to do here.
        </p>
      </div>
    );
  }

  return (
    <div>
      {!compact && (
        <p className="text-xs text-[#77736d]">
          How much do you agree with each statement? You can answer only once, so check your ratings before submitting.
          {lastSaved && ` Last saved ${new Date(lastSaved).toLocaleDateString()}.`}
        </p>
      )}
      <ol className="mt-4 space-y-3">
        {list.map((q, index) => {
          const { criterion, statement } = splitQuestion(q.question);
          return (
            <li key={q.id} className="rounded-xl bg-[#f7f6f3] p-4">
              <p className="text-sm text-[#1b1f3b]">
                <span className="mr-1.5 tabular-nums text-[#a19c94]">{index + 1}.</span>
                <strong>{criterion}.</strong> {statement}
              </p>
              <div className="mt-3 grid grid-cols-5 gap-1.5" role="radiogroup" aria-label={criterion}>
                {SCALE.map((option) => {
                  const on = ratings[q.id] === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      onClick={() => setRatings((current) => ({ ...current, [q.id]: option.value }))}
                      className={`flex min-h-[52px] flex-col items-center justify-center rounded-[10px] px-1 py-2 text-center transition ${on ? "bg-[#1b1f3b] text-white" : "bg-white text-[#4b4a46] ring-1 ring-[#e4e0d9] hover:ring-[#c9c3b9]"}`}
                    >
                      <span className="font-display text-base font-extrabold leading-none">{option.value}</span>
                      <span className="mt-1 text-[10px] leading-tight">{option.label}</span>
                    </button>
                  );
                })}
              </div>
            </li>
          );
        })}
      </ol>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <span className="text-xs text-[#8c877f]">{answered} of {list.length} rated</span>
        <button onClick={save} disabled={saving || !userId} className="h-10 rounded-[10px] bg-[#1b1f3b] px-5 text-xs font-bold text-white hover:bg-[#2c3263] disabled:opacity-40">
          {saving ? "Submitting…" : "Submit evaluation"}
        </button>
      </div>
    </div>
  );
}
