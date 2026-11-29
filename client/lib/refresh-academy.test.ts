import { describe, expect, it, vi } from "vitest";
import { countClassDates } from "./attendance-reports";
import { classOfferingsUpdatedEvent, refreshAcademyData, registerAcademyRefresher } from "./class-offerings";

const S = (class_id: string, attendance_date: string | null) => ({ class_id, attendance_date });

describe("refreshAcademyData", () => {
  it("runs every registered refresher, so one unmount cannot disable others", async () => {
    const a = vi.fn();
    const b = vi.fn();
    const offA = registerAcademyRefresher(a);
    registerAcademyRefresher(b);
    await refreshAcademyData();
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(1);
    offA();
    await refreshAcademyData();
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(2);
  });

  it("survives a failing refresher and emits the update event", async () => {
    const g = globalThis as { window?: unknown };
    const target = new EventTarget();
    const prev = g.window;
    g.window = target;
    const seen = vi.fn();
    target.addEventListener(classOfferingsUpdatedEvent, seen);
    const off = registerAcademyRefresher(() => {
      throw new Error("boom");
    });
    await expect(refreshAcademyData()).resolves.toBeUndefined();
    expect(seen).toHaveBeenCalled();
    off();
    g.window = prev;
  });
});

describe("countClassDates", () => {
  it("counts one per (class, date), only dates today or earlier", () => {
    const sessions = [
      S("c1", "2026-10-19"),
      S("c1", "2026-10-19"),
      S("c1", "2026-10-20"),
      S("c1", "2026-10-21"),
      S("c1", null),
      S("c2", "2026-10-18"),
    ];
    expect(countClassDates(sessions, "c1", "2026-10-20")).toBe(2);
    expect(countClassDates(sessions, "c2", "2026-10-20")).toBe(1);
  });
});
