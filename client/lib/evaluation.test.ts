import { describe, expect, it } from "vitest";
import { interpret, splitQuestion, summarizeEvaluation } from "./evaluation";

describe("system evaluation", () => {
  it("splits criterion and statement", () => {
    expect(splitQuestion("Accuracy: Records are right.")).toEqual({ criterion: "Accuracy", statement: "Records are right." });
  });
  it("uses the standard 5-point reading", () => {
    expect(interpret(4.21).label).toBe("Very high");
    expect(interpret(4.2).label).toBe("High");
    expect(interpret(3.0).label).toBe("Moderate");
    expect(interpret(1.5).label).toBe("Very low");
  });
  it("computes weighted mean, SD and respondents by role", () => {
    const q = [{ id: "q1", question: "Accuracy: x", display_order: 1 }, { id: "q2", question: "Speed: y", display_order: 2 }];
    const a = [
      { user_id: "u1", question_id: "q1", answer: "5" },
      { user_id: "u2", question_id: "q1", answer: "3" },
      { user_id: "u1", question_id: "q2", answer: "4" },
      { user_id: "u2", question_id: "q2", answer: "bad" },
    ];
    const s = summarizeEvaluation(q, a, (id) => (id === "u1" ? "instructor" : "admin"));
    expect(s.criteria[0]).toMatchObject({ n: 2, mean: 4, sd: 1.41 });
    expect(s.criteria[1]).toMatchObject({ n: 1, mean: 4 });
    expect(s.overall).toBe(4);
    expect(s.respondents).toBe(2);
    expect(s.byRole).toEqual({ instructor: 1, admin: 1 });
  });
});
