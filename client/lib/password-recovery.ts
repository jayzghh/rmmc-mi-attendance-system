/**
 * "Forgot password" flow.
 *
 * 1. The sign-in page or Settings asks Supabase to email a reset link
 *    (`resetPassword` in lib/auth.tsx). The link comes back to
 *    /auth/callback, the same page that sign-up links already use.
 * 2. Supabase signs the person in from the link and fires PASSWORD_RECOVERY;
 *    the link itself carries `type=recovery`. Either one marks recovery here.
 * 3. While recovery is marked, RecoveryGate (App.tsx) sends the person to
 *    /reset-password until they choose a new password (or skip it).
 */
import { emailCallbackUrl } from "@/lib/site-url";
import { initialAuthUrl } from "@/lib/supabase";

const KEY = "rmmc-password-recovery";

export function markRecovery(): void {
  try {
    window.sessionStorage.setItem(KEY, "1");
  } catch {
    /* storage blocked: the link's own type=recovery still works once */
  }
}

export function clearRecovery(): void {
  try {
    window.sessionStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

export function inRecovery(): boolean {
  try {
    return window.sessionStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

/** Did this page load come from a password reset email? */
export function linkIsRecovery(url: { hash: string; search: string } = initialAuthUrl): boolean {
  try {
    const params = new URLSearchParams(`${url.hash.replace(/^#/, "")}&${url.search.replace(/^\?/, "")}`);
    return params.get("type") === "recovery";
  } catch {
    return false;
  }
}

// The address bar is read once per page load, so the link may only be acted on once.
let linkHandled = false;

/** True the first time it is asked after loading from a reset link; false after. */
export function takeRecoveryLink(): boolean {
  if (linkHandled) return false;
  linkHandled = true;
  return linkIsRecovery();
}

/** The reset page (or the callback page) has dealt with the link. */
export function consumeRecoveryLink(): void {
  linkHandled = true;
}

/**
 * Where reset emails send people back to (the same page sign-up links use).
 * From a local dev server this is the deployed site, so the link also opens
 * on a phone (see lib/site-url.ts).
 */
export function resetRedirectUrl(): string {
  return emailCallbackUrl();
}

export type PasswordCheck = { id: string; label: string; ok: boolean; required: boolean };

/** The rules, in plain words, so people see what is missing while typing. */
export function checkNewPassword(password: string, again: string, username?: string | null): PasswordCheck[] {
  const lower = password.toLowerCase();
  const name = (username || "").trim().toLowerCase();
  return [
    { id: "length", label: "At least 8 characters", ok: password.length >= 8, required: true },
    { id: "mix", label: "Has letters and numbers", ok: /[a-z]/i.test(password) && /\d/.test(password), required: false },
    { id: "name", label: "Doesn't contain your username", ok: password.length > 0 && (!name || name.length < 3 || !lower.includes(name)), required: true },
    { id: "match", label: "Both passwords match", ok: password.length > 0 && password === again, required: true },
  ];
}

export function passwordReady(checks: PasswordCheck[]): boolean {
  return checks.every((c) => !c.required || c.ok);
}
