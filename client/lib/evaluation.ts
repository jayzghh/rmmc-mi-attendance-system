/**
 * System evaluation (research instrument).
 *
 * Questions live in public.survey_questions (question_type 'rating', 1–5).
 * Each signed-in person answers once per question in
 * public.user_survey_responses (unique user_id + question_id), so the
 * results are real, stored, and one vote per person. Admins read all answers.
 */
import { supabase } from "@/lib/supabase";

type Client = typeof supabase;

export type Question = { id: string; question: string; display_order: number };
export type Answer = { user_id: string; question_id: string; answer: string | null; updated_at?: string };

/** "Accuracy: The system ..." → { criterion: "Accuracy", statement: "The system ..." } */
export function splitQuestion(text: string): { criterion: string; statement: string } {
  const i = text.indexOf(":");
  if (i <= 0 || i > 40) return { criterion: text, statement: "" };
  return { criterion: text.slice(0, i).trim(), statement: text.slice(i + 1).trim() };
}

/** Standard 5-point Likert reading used in Philippine thesis tables. */
export function interpret(mean: number): { label: string; verbal: string } {
  if (mean >= 4.21) return { label: "Very high", verbal: "Strongly agree" };
  if (mean >= 3.41) return { label: "High", verbal: "Agree" };
  if (mean >= 2.61) return { label: "Moderate", verbal: "Neutral" };
  if (mean >= 1.81) return { label: "Low", verbal: "Disagree" };
  return { label: "Very low", verbal: "Strongly disagree" };
}

export const SCALE = [
  { value: 5, label: "Strongly agree" },
  { value: 4, label: "Agree" },
  { value: 3, label: "Neutral" },
  { value: 2, label: "Disagree" },
  { value: 1, label: "Strongly disagree" },
] as const;

function score(answer: string | null | undefined): number | null {
  const n = Number(answer);
  return Number.isInteger(n) && n >= 1 && n <= 5 ? n : null;
}

export type CriterionResult = {
  questionId: string;
  criterion: string;
  statement: string;
  n: number;
  mean: number;
  sd: number;
  counts: Record<1 | 2 | 3 | 4 | 5, number>;
};

export type EvaluationSummary = {
  criteria: CriterionResult[];
  respondents: number;
  byRole: Record<string, number>;
  overall: number | null;
};

export function summarizeEvaluation(questions: Question[], answers: Answer[], roleOf: (userId: string) => string): EvaluationSummary {
  const respondents = new Set<string>();
  const criteria = [...questions]
    .sort((a, b) => a.display_order - b.display_order)
    .map((q) => {
      const scores: number[] = [];
      const counts = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } as Record<1 | 2 | 3 | 4 | 5, number>;
      for (const a of answers) {
        if (a.question_id !== q.id) continue;
        const s = score(a.answer);
        if (s === null) continue;
        scores.push(s);
        counts[s as 1 | 2 | 3 | 4 | 5] += 1;
        respondents.add(a.user_id);
      }
      const n = scores.length;
      const mean = n ? scores.reduce((x, y) => x + y, 0) / n : 0;
      const sd = n > 1 ? Math.sqrt(scores.reduce((acc, s) => acc + (s - mean) ** 2, 0) / (n - 1)) : 0;
      const { criterion, statement } = splitQuestion(q.question);
      return { questionId: q.id, criterion, statement, n, mean: round2(mean), sd: round2(sd), counts };
    });
  const answered = criteria.filter((c) => c.n > 0);
  const overall = answered.length ? round2(answered.reduce((acc, c) => acc + c.mean, 0) / answered.length) : null;
  const byRole: Record<string, number> = {};
  for (const id of respondents) {
    const role = roleOf(id) || "other";
    byRole[role] = (byRole[role] ?? 0) + 1;
  }
  return { criteria, respondents: respondents.size, byRole, overall };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export async function fetchQuestions(client: Client = supabase): Promise<Question[]> {
  const { data, error } = await client
    .from("survey_questions")
    .select("id,question,display_order,question_type")
    .eq("question_type", "rating")
    .order("display_order");
  if (error) throw new Error(error.message || "Couldn't load the evaluation questions.");
  return (data ?? []) as Question[];
}

/** Admins get every answer; everyone else only their own (RLS). */
export async function fetchAnswers(client: Client = supabase): Promise<Answer[]> {
  const { data, error } = await client.from("user_survey_responses").select("user_id,question_id,answer,updated_at");
  if (error) throw new Error(error.message || "Couldn't load the answers.");
  return (data ?? []) as Answer[];
}

export async function saveMyAnswers(userId: string, ratings: Record<string, number>, client: Client = supabase): Promise<void> {
  const rows = Object.entries(ratings)
    .filter(([, value]) => value >= 1 && value <= 5)
    .map(([question_id, value]) => ({ user_id: userId, question_id, answer: String(value), updated_at: new Date().toISOString() }));
  if (rows.length === 0) throw new Error("Rate at least one item first.");
  const { error } = await client.from("user_survey_responses").upsert(rows, { onConflict: "user_id,question_id" });
  if (error) throw new Error(error.message || "Couldn't save your answers.");
}
