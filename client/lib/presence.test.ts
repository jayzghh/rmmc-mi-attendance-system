import { describe, expect, it } from "vitest";
import { activityLabel } from "./presence";

describe("activityLabel", () => {
  const now = Date.parse("2026-10-21T10:00:00Z");
  it("is active now when the app is open or the heartbeat is fresh", () => {
    expect(activityLabel(null, true, now)).toEqual({ text: "Active now", online: true });
    expect(activityLabel("2026-10-21T09:58:30Z", false, now).online).toBe(true);
  });
  it("counts minutes, hours and days", () => {
    expect(activityLabel("2026-10-21T09:48:00Z", false, now).text).toBe("Active 12 min ago");
    expect(activityLabel("2026-10-21T07:00:00Z", false, now).text).toBe("Active 3 hours ago");
    expect(activityLabel("2026-10-20T09:00:00Z", false, now).text).toBe("Active 1 day ago");
    expect(activityLabel("2026-09-01T09:00:00Z", false, now).text).toMatch(/^Last active/);
    expect(activityLabel(null, false, now).text).toBe("Not active yet");
  });
});
