/**
 * Student names on attendance reports are written "Last name, First name"
 * (the way school class records list them), so the report rows, which are
 * sorted by name, come out alphabetical by last name.
 *
 * Only the reports use this. Every other page keeps the name exactly as it
 * was imported.
 */

/** Words that belong to the last name when they come right before it: "Dela Cruz", "De los Santos", "San Juan". */
const PARTICLES = new Set([
  "de", "del", "dela", "della", "delos", "des", "di", "da", "das", "do", "dos", "du",
  "la", "las", "le", "los", "san", "santa", "sta", "sta.", "sto", "sto.", "van", "von",
]);

/** Name suffixes stay with the first name: "Dela Cruz, Juan Jr." */
const SUFFIXES = new Set(["jr", "jr.", "sr", "sr.", "ii", "iii", "iv", "v"]);

/**
 * "Juan A. Dela Cruz Jr." -> "Dela Cruz, Juan A. Jr."
 * A name that already has a comma ("Alvarez, Aaron") is kept as it is.
 * A one-word name is kept as it is.
 */
export function reportName(fullName: string | null | undefined): string {
  const clean = (fullName ?? "").replace(/\s+/g, " ").trim();
  if (!clean) return "";
  if (clean.includes(",")) {
    const [last, ...rest] = clean.split(",");
    const first = rest.join(",").replace(/\s+/g, " ").trim();
    return first ? `${last.trim()}, ${first}` : last.trim();
  }
  const words = clean.split(" ");
  if (words.length < 2) return clean;

  let end = words.length;
  const suffix: string[] = [];
  while (end > 2 && SUFFIXES.has(words[end - 1].toLowerCase())) {
    suffix.unshift(words[end - 1]);
    end -= 1;
  }
  // The last word is the last name; particles right before it join it,
  // but at least one word is always left for the first name.
  let start = end - 1;
  while (start > 1 && PARTICLES.has(words[start - 1].toLowerCase())) start -= 1;

  const last = words.slice(start, end).join(" ");
  const first = [...words.slice(0, start), ...suffix].join(" ");
  return `${last}, ${first}`;
}
