/**
 * Shared code between client and server
 * Useful to share types between client and server
 * and/or small pure JS functions that can be used on both client and server
 */

/**
 * Example response type for /api/demo
 */
export interface DemoResponse {
  message: string;
}

// ---------------------------------------------------------------------------
// Shared authentication helpers (pure functions, safe for client + server).
// ---------------------------------------------------------------------------

/** Normalize a username for case-insensitive comparison. */
export function normalizeUsername(username: string): string {
  return (username || "").trim().toLowerCase();
}

/** Allowed username characters: letters, numbers, underscore, period. */
export const USERNAME_PATTERN = /^[a-zA-Z0-9_.]+$/;

export function validateUsername(username: string): { ok: boolean; error: string } {
  const trimmed = (username || "").trim();
  if (!trimmed) return { ok: false, error: "Username is required." };
  if (trimmed.length < 3) return { ok: false, error: "Username must be at least 3 characters." };
  if (trimmed.length > 30) return { ok: false, error: "Username must be at most 30 characters." };
  if (/\s/.test(trimmed)) return { ok: false, error: "Username can only contain letters, numbers, periods, and underscores." };
  if (!USERNAME_PATTERN.test(trimmed)) return { ok: false, error: "Username can only contain letters, numbers, periods, and underscores." };
  return { ok: true, error: "" };
}

/** Mask an email for display, e.g. jessie@gmail.com -> j***@gmail.com */
export function maskEmail(email: string): string {
  const trimmed = (email || "").trim();
  const at = trimmed.indexOf("@");
  if (at <= 0) return "***";
  const local = trimmed.slice(0, at);
  const domain = trimmed.slice(at + 1);
  return `${local.slice(0, 1)}***@${domain}`;
}

/** Very small email format check (Supabase is the source of truth). */
export function isValidEmailFormat(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test((email || "").trim());
}

function sanitizeUsernameBase(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9_.]/g, "").replace(/^[._]+|[._]+$/g, "");
}

/** Build up to 3 username suggestions from a first/last name pair. */
export function buildUsernameSuggestions(firstName: string, lastName: string): string[] {
  const first = sanitizeUsernameBase(firstName.trim());
  const last = sanitizeUsernameBase(lastName.trim());
  if (!first || !last) return [];
  const candidates = [`${first}.${last}`, `${first}${last}`, `${first}_${last}`];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const candidate of candidates) {
    if (candidate.length < 3 || candidate.length > 30) continue;
    if (seen.has(candidate)) continue;
    seen.add(candidate);
    out.push(candidate);
  }
  return out;
}
