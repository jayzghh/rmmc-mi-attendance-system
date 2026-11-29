/** "13:00" or "13:00:00" → "1:00 PM". Leaves anything it can't read as-is. */
export function formatClock(value: string | null | undefined): string {
  const text = (value || "").trim();
  const match = /^(\d{1,2}):(\d{2})/.exec(text);
  if (!match) return text;
  let hour = Number(match[1]);
  const minute = match[2];
  const suffix = hour >= 12 ? "PM" : "AM";
  hour = hour % 12 || 12;
  return `${hour}:${minute} ${suffix}`;
}

export function timeRange(start: string | null | undefined, end: string | null | undefined): string {
  const a = formatClock(start);
  const b = formatClock(end);
  if (a && b) return `${a} – ${b}`;
  return a || b || "No time set";
}

/** "Mon, 1:00 PM – 3:00 PM · RM 301" (only the parts that are set). */
export function scheduleLine(c: { day?: string | null; startTime?: string | null; endTime?: string | null; room?: string | null }): string {
  const time = c.startTime || c.endTime ? timeRange(c.startTime, c.endTime) : "";
  const when = [c.day ?? "", time].filter(Boolean).join(", ");
  return [when, c.room ?? ""].filter(Boolean).join(" · ");
}

/** "2073" → "CN 2073"; a value that already starts with "CN" is kept. */
export function cnLabel(cn: string | null | undefined): string {
  const v = (cn || "").trim();
  if (!v) return "";
  return /^cn\b/i.test(v) ? v : `CN ${v}`;
}
