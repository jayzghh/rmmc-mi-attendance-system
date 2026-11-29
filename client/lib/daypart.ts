import { useEffect, useState } from "react";

/** Three scenes for the dashboard banner and the campus buddy. */
export type DayPart = "morning" | "noon" | "night";

/** Morning 5:00–11:59, noon (afternoon) 12:00–17:59, night 18:00–4:59. */
export function getDayPart(date: Date = new Date()): DayPart {
  const h = date.getHours();
  if (h >= 5 && h < 12) return "morning";
  if (h >= 12 && h < 18) return "noon";
  return "night";
}

export function greetingFor(part: DayPart): string {
  return part === "morning" ? "Good morning" : part === "noon" ? "Good afternoon" : "Good evening";
}

export const DAY_PART_LABEL: Record<DayPart, string> = {
  morning: "Morning",
  noon: "Afternoon",
  night: "Night",
};

/** Current time, refreshed every `ms` milliseconds. Use only in small components. */
export function useNow(ms = 1000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), ms);
    return () => window.clearInterval(id);
  }, [ms]);
  return now;
}

/** Day part that only re-renders when the part actually changes (checked every 20s). */
export function useDayPart(): DayPart {
  const [part, setPart] = useState<DayPart>(() => getDayPart());
  useEffect(() => {
    const id = window.setInterval(() => setPart(getDayPart()), 20_000);
    return () => window.clearInterval(id);
  }, []);
  return part;
}
