import { describe, expect, it } from "vitest";
import { checkNewPassword, linkIsRecovery, passwordReady } from "./password-recovery";

describe("password rules", () => {
  it("needs 8 characters, a match, and no username inside", () => {
    expect(passwordReady(checkNewPassword("", "", "jfacardo"))).toBe(false);
    expect(passwordReady(checkNewPassword("short1", "short1", "jfacardo"))).toBe(false);
    expect(passwordReady(checkNewPassword("longenough1", "longenough2", "jfacardo"))).toBe(false);
    expect(passwordReady(checkNewPassword("my-jfacardo-2026", "my-jfacardo-2026", "jfacardo"))).toBe(false);
    expect(passwordReady(checkNewPassword("blue-chair-2026", "blue-chair-2026", "jfacardo"))).toBe(true);
  });
  it("letters and numbers are only recommended", () => {
    const checks = checkNewPassword("onlyletterslong", "onlyletterslong", null);
    expect(checks.find((c) => c.id === "mix")?.ok).toBe(false);
    expect(passwordReady(checks)).toBe(true);
  });
  it("an empty password ticks nothing", () => {
    expect(checkNewPassword("", "", "jfacardo").every((c) => !c.ok)).toBe(true);
  });
});

describe("reset links", () => {
  it("knows a password reset link from other email links", () => {
    expect(linkIsRecovery({ hash: "#access_token=x&type=recovery", search: "" })).toBe(true);
    expect(linkIsRecovery({ hash: "#access_token=x&type=signup", search: "" })).toBe(false);
    expect(linkIsRecovery({ hash: "", search: "?code=abc" })).toBe(false);
  });
});
