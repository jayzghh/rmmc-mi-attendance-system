/** Academic years are generated, never hardcoded. Format "YYYY–YYYY" with an EN DASH (U+2013).
 *  The school year starts in June: June 2026 → "2026–2027", May 2027 → still "2026–2027". */
export const ACADEMIC_YEAR_START_MONTH = 5; // 0-based, 5 = June
const YEAR_RE = /^(\d{4})–(\d{4})$/;
export function formatAcademicYear(startYear: number): string { return `${startYear}–${startYear + 1}`; }
export function academicStartYear(now: Date = new Date()): number {
  const y = now.getFullYear();
  return now.getMonth() >= ACADEMIC_YEAR_START_MONTH ? y : y - 1;
}
export function currentAcademicYear(now: Date = new Date()): string { return formatAcademicYear(academicStartYear(now)); }
export function canonicalAcademicYear(value: unknown): string {
  const m = String(value ?? "").trim().match(/(\d{4})\D+(\d{2,4})/);
  if (!m) return "";
  const end = m[2].length === 2 ? m[1].slice(0, 2) + m[2] : m[2];
  return `${m[1]}–${end}`;
}
export function academicYearOptions(input: { now?: Date; back?: number; ahead?: number; extra?: Array<string | null | undefined> } = {}): string[] {
  const { now = new Date(), back = 1, ahead = 2, extra = [] } = input;
  const start = academicStartYear(now);
  const set = new Set<string>();
  for (let y = start - back; y <= start + ahead; y += 1) set.add(formatAcademicYear(y));
  for (const v of extra) { const c = canonicalAcademicYear(v); if (c && YEAR_RE.test(c)) set.add(c); }
  return Array.from(set).sort();
}
