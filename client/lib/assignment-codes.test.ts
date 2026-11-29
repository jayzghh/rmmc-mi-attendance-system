import { describe, expect, it } from "vitest";
import { pickDisplayCodes } from "./academic";

describe("pickDisplayCodes", () => {
  it("shows the newest active code per class", () => {
    const map = pickDisplayCodes([
      { class_id: "c1", code: "ASG-OLD111", status: "inactive", created_at: "2026-10-01" },
      { class_id: "c1", code: "ASG-NEW222", status: "active", created_at: "2026-10-05" },
      { class_id: "c2", code: "ASG-USED33", status: "used", created_at: "2026-10-02" },
    ]);
    expect(map.get("c1")).toEqual({ code: "ASG-NEW222", status: "active" });
    expect(map.get("c2")).toEqual({ code: "ASG-USED33", status: "used" });
  });
  it("keeps an active code over a newer retired one, whatever the input order", () => {
    const map = pickDisplayCodes([
      { class_id: "c1", code: "ASG-LATEX1", status: "inactive", created_at: "2026-10-09" },
      { class_id: "c1", code: "ASG-ACTIVE", status: "active", created_at: "2026-10-03" },
    ]);
    expect(map.get("c1")?.code).toBe("ASG-ACTIVE");
  });
});

import { redeemErrorMessage } from "./academic";
describe("redeemErrorMessage", () => {
  it("turns database errors into plain text", () => {
    expect(redeemErrorMessage("P0001", "Invalid assignment code")?.message).toMatch(/Invalid assignment code/);
    expect(redeemErrorMessage("P0001", "Class already assigned to another instructor")?.kind).toBe("denied");
    expect(redeemErrorMessage("23514", 'new row violates check constraint "assignment_codes_status_check"')?.message).toMatch(/database update/);
    expect(redeemErrorMessage("XX000", "boom")).toBeNull();
  });
});
