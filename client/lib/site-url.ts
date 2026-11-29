/**
 * Where links inside emails (password reset, sign-up confirmation) take
 * people.
 *
 * On the live site that is the site itself. While the app runs on a
 * developer's computer (localhost, 127.0.0.1 or a home-network address), a
 * link to that address only opens on the same computer and only while the
 * dev server runs, so Gmail on a phone shows "This site can't be reached".
 * Email links then point at the deployed site instead, which uses the same
 * Supabase project, so the link works from any device.
 *
 * VITE_PUBLIC_SITE_URL overrides the deployed address (set it to
 * http://localhost:8080 to test email links on this computer only).
 */
export const DEPLOYED_SITE = "https://faculty-depthub.netlify.app";

/** localhost, 127.x, ::1, 0.0.0.0, *.localhost and private network addresses. */
export function isLocalHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (h === "localhost" || h.endsWith(".localhost") || h === "::1" || h === "0.0.0.0") return true;
  const ip = h.match(/^(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/);
  if (!ip) return false;
  const a = Number(ip[1]);
  const b = Number(ip[2]);
  return a === 127 || a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31);
}

function configuredSite(): string {
  const raw = (import.meta.env.VITE_PUBLIC_SITE_URL as string | undefined) ?? "";
  return raw.trim().replace(/\/+$/, "");
}

/** The site address to put in an emailed link. */
export function emailLinkOrigin(
  location: { hostname: string; origin: string } = window.location,
  configured: string = configuredSite(),
): string {
  if (!isLocalHost(location.hostname)) return location.origin;
  return configured || DEPLOYED_SITE;
}

/** Emailed links come back through /auth/callback, which signs the person in. */
export function emailCallbackUrl(): string {
  return `${emailLinkOrigin()}/auth/callback`;
}
