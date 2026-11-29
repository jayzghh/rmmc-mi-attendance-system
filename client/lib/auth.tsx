import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { Session, User } from "@supabase/supabase-js";
import { requestDepartmentHead } from "@/lib/adminRequests";
import { supabase } from "@/lib/supabase";
import { isValidEmailFormat, normalizeUsername, validateUsername } from "@shared/api";
import { markRecovery, resetRedirectUrl } from "@/lib/password-recovery";
import { emailCallbackUrl } from "@/lib/site-url";

// One reset email per click: a second request while the first is still
// sending would email a second link and make the first one invalid.
const resetsInFlight = new Map<string, Promise<{ error: string; sent: boolean }>>();

export type Role = "admin" | "instructor";
export type AccountType = "instructor" | "admin";

// NOTE: the legacy `requested_role` column (old admin-approval workflow) is
// intentionally not selected or used anywhere. It may remain in the database
// for compatibility, but application behavior never depends on it.

export interface Profile {
  id: string;
  full_name: string | null;
  first_name?: string | null;
  last_name?: string | null;
  username?: string | null;
  email: string | null;
  role: Role | null;
  onboarding_completed?: boolean | null;
  email_verified?: boolean | null;
  avatar_url?: string | null;
  auth_provider?: string | null;
  account_status?: string | null;
  last_login_at?: string | null;
  /** Department the account belongs to (set by approval or class assignment). */
  department_id?: string | null;
  bio?: string | null;
  cover_url?: string | null;
  created_at?: string;
  updated_at?: string;
}

export type LinkSignupResult =
  | { profile: Profile | null; error: string; needsEmailConfirmation: boolean; email: string; emailExists: boolean };

export type PasswordSignInResult =
  | { profile: Profile | null; error: string; email: string; needsEmailConfirmation: boolean };

export interface AuthContextValue {
  user: User | null;
  session: Session | null;
  profile: Profile | null;
  role: Role | null;
  isAdmin: boolean;
  initializing: boolean;
  profileError: string;
  onboardingCompleted: boolean;
  needsOnboarding: boolean;
  signUpWithLink: (input: { firstName: string; lastName: string; email: string; username: string; password: string; captchaToken?: string }) => Promise<LinkSignupResult>;
  signInWithIdentifier: (input: { identifier: string; password: string; captchaToken?: string }) => Promise<PasswordSignInResult>;
  resendSignupConfirmation: (email: string, captchaToken?: string) => Promise<{ error: string }>;
  resetPassword: (email: string, captchaToken?: string) => Promise<{ error: string; sent: boolean }>;
  signInWithGoogle: () => Promise<{ error: string }>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  isUsernameTaken: (username: string, excludeUserId?: string) => Promise<boolean>;
  completeOnboarding: (input: { firstName: string; lastName: string; username: string; accountType: AccountType; departmentName?: string }) => Promise<{ profile: Profile | null; error: string; code: "session" | "username" | "permission" | "constraint" | "migration" | "" }>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

// Browser-only copies of a person's data (old profile photo/name, local
// messages, drafts, notifications, chosen department). They must never leak
// to the next person who signs in on the same computer.
const PERSONAL_CACHE_KEYS = [
  "rmmc-admin-profile",
  "rmmc-instructor-profile",
  "rmmc-messages-v1",
  "rmmc-drafts-v1",
  "rmmc-notifications-v1",
  "rmmc-attendance-records",
  "rmmc-attendance-sessions",
  "rmmc-faculty-codes",
  "rmmc.activeDepartment",
];
const CACHE_OWNER_KEY = "rmmc-cache-owner";

function clearPersonalCaches(): void {
  try {
    for (const key of PERSONAL_CACHE_KEYS) localStorage.removeItem(key);
    localStorage.removeItem(CACHE_OWNER_KEY);
  } catch {
    /* storage unavailable */
  }
  // Tell open screens to re-read (they drop the old person's name/photo).
  try {
    for (const name of ["rmmc-instructor-profile-updated", "rmmc-admin-profile-updated"]) window.dispatchEvent(new Event(name));
  } catch {
    /* ignore */
  }
}

/** Wipe the browser copies when a different account signs in. */
export function claimPersonalCaches(userId: string | null | undefined): void {
  if (!userId) return;
  try {
    const owner = localStorage.getItem(CACHE_OWNER_KEY);
    if (owner === userId) return;
    clearPersonalCaches();
    localStorage.setItem(CACHE_OWNER_KEY, userId);
  } catch {
    /* storage unavailable */
  }
}

export function dashboardPathFor(role: Role | null): string {
  return role === "admin" ? "/admin" : "/instructor";
}

// Trusted administrator signal. Reads ONLY the server-set
// `app_metadata.role` claim from the authenticated JWT session.
// NEVER trusts `user_metadata.role` (user-editable) or `profiles.role`
// (client-writable while profiles RLS is disabled) as admin proof.
export function isTrustedAdmin(user: { app_metadata?: Record<string, unknown> | null } | null | undefined): boolean {
  return user?.app_metadata?.role === "admin";
}

// A profile is fully onboarded only when every required piece exists.
// Role is never defaulted: NULL (not yet chosen) means incomplete.
export function isProfileComplete(p: Profile | null): boolean {
  if (!p) return false;
  // Authentication success and application profile completion are two
  // different things. A Google name / full_name alone NEVER completes a
  // profile: username, role, and the explicit flag are all required.
  if (p.onboarding_completed !== true) return false;
  if (!p.first_name?.trim() || !p.last_name?.trim() || !p.full_name?.trim()) return false;
  if (!p.email?.trim()) return false;
  if (p.role !== "admin" && p.role !== "instructor") return false;
  if (!p.username?.trim()) return false;
  return true;
}

export function friendlyAuthError(message: string): string {
  const normalized = (message || "").toLowerCase();
  if (!normalized) return "Unable to complete the request. Please try again.";
  if (normalized.includes("invalid login credentials")) return "Incorrect username/Gmail or password.";
  if (normalized.includes("sending confirmation") || normalized.includes("sending email") || normalized.includes("smtp") || normalized.includes("error sending"))
    return "We couldn't send the confirmation email right now. Please try again in a few minutes.";
  if (normalized.includes("email not confirmed") || normalized.includes("email not verified") || normalized.includes("verify your email"))
    return "Please verify your email before signing in.";
  if (normalized.includes("user already registered") || normalized.includes("already registered") || normalized.includes("already exists"))
    return "An account already exists with this email.";
  if (normalized.includes("password should be at least") || normalized.includes("password must be"))
    return "Password must be at least 8 characters.";
  if (normalized.includes("unable to validate email") || normalized.includes("invalid email") || normalized.includes("email address is invalid"))
    return "Please enter a valid email address.";
  if (normalized.includes("signup is disabled") || normalized.includes("signups are disabled") || normalized.includes("sign-ups are disabled"))
    return "New account creation is currently disabled. Please contact an administrator.";
  if (normalized.includes("provider is not enabled") || normalized.includes("provider not enabled") || normalized.includes("unsupported provider"))
    return "Google sign-in is not enabled in Supabase yet. Please contact an administrator.";
  if (normalized.includes("cancelled") || normalized.includes("canceled") || normalized.includes("access_denied") || normalized.includes("user denied"))
    return "Google sign-in was cancelled.";
  // Cloudflare Turnstile (Supabase "CAPTCHA protection"): missing, used or expired check.
  if (normalized.includes("captcha")) return "Please finish the security check, then try again.";
  if (normalized.includes("otp") && normalized.includes("expired")) return "That code has expired. Please request a new code.";
  if (normalized.includes("otp") || normalized.includes("token") || normalized.includes("code"))
    return "That code is incorrect or has expired.";
  if (normalized.includes("oauth") || normalized.includes("google"))
    return "Unable to sign in with Google. Please try again.";
  if (normalized.includes("rate limit") || normalized.includes("too many requests") || normalized.includes("email rate limit"))
    return "Too many attempts. Please wait a moment and try again.";
  if (normalized.includes("network") || normalized.includes("fetch"))
    return "Network error. Please check your connection and try again.";
  return "Unable to complete the request. Please try again.";
}

function isMissingColumnError(message: string): boolean {
  const m = (message || "").toLowerCase();
  return m.includes("column") || m.includes("schema cache") || m.includes("could not find");
}

const FULL_SELECT = "id, full_name, first_name, last_name, username, email, role, onboarding_completed, email_verified, avatar_url, auth_provider, account_status, last_login_at, department_id, bio, cover_url, created_at, updated_at";
const ONBOARDING_SELECT = "id, full_name, first_name, last_name, email, role, onboarding_completed, created_at, updated_at";
const LEGACY_SELECT = "id, full_name, email, role, created_at, updated_at";

async function fetchProfileById(userId: string): Promise<Profile | null> {
  const full = await supabase.from("profiles").select(FULL_SELECT).eq("id", userId).maybeSingle();
  if (!full.error) return (full.data as Profile | null) ?? null;
  if (!isMissingColumnError(full.error.message)) return null;
  const mid = await supabase.from("profiles").select(ONBOARDING_SELECT).eq("id", userId).maybeSingle();
  if (!mid.error) {
    // Table has onboarding columns but no username column yet: the strict
    // completeness rule (username required) keeps these rows incomplete.
    const row = mid.data as Profile;
    if (!row) return null;
    const { username: _omit, ...rest } = row as Profile & { username?: unknown };
    void _omit;
    return rest;
  }
  if (mid.error && !isMissingColumnError(mid.error.message)) return null;
  const legacy = await supabase.from("profiles").select(LEGACY_SELECT).eq("id", userId).maybeSingle();
  if (legacy.error || !legacy.data) return null;
  const row = legacy.data as Profile;
  // Table predates the onboarding columns entirely. A full_name here (e.g.
  // supplied automatically by Google) is NOT proof of application setup, so
  // these rows are ALWAYS incomplete until the migration runs and the user
  // finishes onboarding. This is what stops new Google users from landing
  // on a dashboard.
  return {
    ...row,
    first_name: null,
    last_name: null,
    onboarding_completed: false,
  };
}

async function ensureProfile(user: User): Promise<{ profile: Profile | null; error: string }> {
  const existing = await fetchProfileById(user.id);
  if (existing) return { profile: existing, error: "" };
  // Fallback when the trigger has not created the profile yet.
  // Role stays NULL until the user explicitly chooses Admin/Instructor
  // (never defaulted to instructor), and the row stays incomplete.
  const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
  const pick = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  const firstName = pick(meta.first_name) ?? pick((meta.full_name as string | undefined)?.split(" ")[0]);
  const lastNameRaw = pick(meta.last_name);
  const fullMeta = pick(meta.full_name) ?? pick(meta.name);
  const lastName = lastNameRaw ?? (fullMeta && firstName ? fullMeta.slice(firstName.length).trim() || null : null);
  const username = pick(meta.username);
  const rawRole = typeof meta.role === "string" ? meta.role.toLowerCase() : "";
  // The fallback row must never grant admin: user_metadata is self-asserted.
  // Only "instructor" is carried over; anything else stays NULL for onboarding.
  const role: Role | null = rawRole === "instructor" ? "instructor" : null;
  const fullName = fullMeta ?? (firstName && lastName ? `${firstName} ${lastName}` : (firstName ?? ""));
  const baseRow = {
    id: user.id,
    email: user.email ?? "",
    full_name: fullName,
    first_name: firstName,
    last_name: lastName,
    username,
    role,
    onboarding_completed: false,
  };
  const attempt = await supabase.from("profiles").insert(baseRow);
  if (attempt.error) {
    if (isMissingColumnError(attempt.error.message)) {
      // Very old table shape (may still require NOT NULL role): keep the
      // row incomplete; it can never route anywhere until migrated.
      const legacyRow = {
        id: baseRow.id,
        email: baseRow.email,
        full_name: baseRow.full_name,
        role: baseRow.role ?? "instructor",
      };
      const legacyInsert = await supabase.from("profiles").insert(legacyRow);
      if (legacyInsert.error) {
        const retry = await fetchProfileById(user.id);
        if (retry) return { profile: retry, error: "" };
        return { profile: null, error: "Your profile could not be loaded." };
      }
    } else {
      const retry = await fetchProfileById(user.id);
      if (retry) return { profile: retry, error: "" };
      return { profile: null, error: "Your profile could not be loaded." };
    }
  }
  const created = await fetchProfileById(user.id);
  if (created) return { profile: created, error: "" };
  return { profile: null, error: "Your profile could not be loaded." };
}

// Best-effort sign-in bookkeeping: last login + verified/provider/avatar
// sync. Called ONLY on genuine sign-in events (SIGNED_IN), never on
// session refresh (INITIAL_SESSION) and never on failed attempts.
async function touchLogin(authUser: User): Promise<void> {
  try {
    const meta = (authUser.user_metadata ?? {}) as Record<string, unknown>;
    const avatar =
      (typeof meta.avatar_url === "string" && meta.avatar_url) ||
      (typeof meta.picture === "string" && meta.picture) ||
      null;
    const provider =
      (typeof authUser.app_metadata?.provider === "string" && (authUser.app_metadata.provider as string)) || "email";
    await supabase
      .from("profiles")
      .update({
        last_login_at: new Date().toISOString(),
        email_verified: !!authUser.email_confirmed_at,
        auth_provider: provider,
      })
      .eq("id", authUser.id);
    // The Google picture is only a starting photo. Never overwrite a photo the
    // user uploaded: fill avatar_url only while it is still empty.
    if (avatar) {
      await supabase
        .from("profiles")
        .update({ avatar_url: avatar })
        .eq("id", authUser.id)
        .or("avatar_url.is.null,avatar_url.eq.");
    }
  } catch {
    // Bookkeeping must never break authentication.
  }
}

async function checkUsernameTaken(username: string, excludeUserId?: string): Promise<{ taken: boolean; checkFailed: boolean }> {
  const normalized = normalizeUsername(username);
  if (!normalized) return { taken: false, checkFailed: false };
  const query = await supabase.from("profiles").select("id").ilike("username", normalized).limit(5);
  if (query.error) {
    if (isMissingColumnError(query.error.message)) return { taken: false, checkFailed: false };
    return { taken: false, checkFailed: true };
  }
  const rows = (query.data ?? []) as { id: string }[];
  const others = excludeUserId ? rows.filter((r) => r.id !== excludeUserId) : rows;
  return { taken: others.length > 0, checkFailed: false };
}

/**
 * Username sign-in on the server (Edge Function `login-with-username`): the
 * server finds the email and signs in, so the browser never learns anyone's
 * email from a username. Returns null when the function can't be reached
 * (then the older lookup path is used).
 */
async function signInWithUsernameOnServer(
  username: string,
  password: string,
  captchaToken?: string,
): Promise<{ ok: true } | { ok: false; error: string; needsEmailConfirmation: boolean } | null> {
  const base = (import.meta.env.VITE_SUPABASE_URL as string | undefined) ?? "";
  const key = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined) ?? "";
  if (!base || !key) return null;
  let res: Response;
  try {
    res = await fetch(`${base.replace(/\/$/, "")}/functions/v1/login-with-username`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: key },
      body: JSON.stringify({ identifier: username, password, ...(captchaToken ? { captchaToken } : {}) }),
    });
  } catch {
    return null;
  }
  if (res.status === 404 || res.status === 403 || res.status >= 500) return null;
  const body = (await res.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; error?: string; code?: string };
  if (res.ok && body.access_token && body.refresh_token) {
    const { error } = await supabase.auth.setSession({ access_token: body.access_token, refresh_token: body.refresh_token });
    if (error) return { ok: false, error: "Unable to complete the request. Please try again.", needsEmailConfirmation: false };
    return { ok: true };
  }
  return {
    ok: false,
    error: body.error || "Incorrect username/Gmail or password.",
    needsEmailConfirmation: body.code === "email_not_confirmed",
  };
}

/**
 * Resolve a "Username or Gmail" identifier to the Supabase auth email.
 * Email identifiers are used directly. Usernames go through the secure
 * server endpoint first (service-role key, rate-limited); if the server
 * lookup is not configured, falls back to a single-row RLS-governed query.
 * Throws a user-facing Error message on failure.
 */
async function resolveEmailForIdentifier(identifier: string): Promise<string> {
  const trimmed = identifier.trim();
  if (!trimmed) throw new Error("Enter your username or Gmail.");
  if (trimmed.includes("@")) {
    if (!isValidEmailFormat(trimmed)) throw new Error("Please enter a valid email address.");
    return trimmed;
  }
  const validity = validateUsername(trimmed);
  if (!validity.ok) throw new Error("Incorrect username or Gmail.");
  try {
    const res = await fetch("/api/auth/resolve-login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identifier: trimmed }),
    });
    if (res.ok) {
      const body = (await res.json()) as { email?: string };
      if (body.email && isValidEmailFormat(body.email)) return body.email.trim();
      throw new Error("Incorrect username or Gmail.");
    }
    if (res.status === 404) throw new Error("Incorrect username or Gmail.");
    if (res.status === 429) throw new Error("Too many attempts. Please wait a moment and try again.");
    if (res.status !== 501) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(body.error || "Unable to complete the request. Please try again.");
    }
    // 501: server lookup not configured -> RLS-governed single-row fallback.
  } catch (e) {
    if (e instanceof Error && (e.message === "Incorrect username or Gmail." || e.message.startsWith("Too many") || e.message === "Enter your username or Gmail.")) throw e;
    if (e instanceof TypeError) {
      // Network failure reaching the lookup endpoint: try direct fallback below.
    } else if (e instanceof Error && e.message !== "Failed to fetch") {
      throw e;
    }
  }
  const normalized = normalizeUsername(trimmed);
  const { data, error } = await supabase.from("profiles").select("email").ilike("username", normalized).maybeSingle();
  if (error || !data?.email) throw new Error("Incorrect username or Gmail.");
  return (data.email as string).trim();
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [initializing, setInitializing] = useState(true);
  const [profileError, setProfileError] = useState("");

  const loadProfile = useCallback(async (authUser: User | null) => {
    if (!authUser) {
      setProfile(null);
      setProfileError("");
      return;
    }
    const { profile: loaded, error } = await ensureProfile(authUser);
    setProfile(loaded);
    setProfileError(loaded ? "" : error);
  }, []);

  useEffect(() => {
    let active = true;
    supabase.auth
      .getSession()
      .then(async ({ data }) => {
        if (!active) return;
        claimPersonalCaches(data.session?.user?.id);
        setSession(data.session);
        setUser(data.session?.user ?? null);
        await loadProfile(data.session?.user ?? null);
        if (active) setInitializing(false);
      })
      .catch(() => {
        if (active) setInitializing(false);
      });
    const { data: listener } = supabase.auth.onAuthStateChange(async (event, nextSession) => {
      // Signed in from a password reset email: ask for the new password next.
      if (event === "PASSWORD_RECOVERY") markRecovery();
      claimPersonalCaches(nextSession?.user?.id);
      setSession(nextSession);
      setUser(nextSession?.user ?? null);
      await loadProfile(nextSession?.user ?? null);
      // SIGNED_IN fires for real sign-ins (password, OAuth, link, OTP) but
      // NOT for session refresh (INITIAL_SESSION): record the login then.
      if (event === "SIGNED_IN" && nextSession?.user) {
        await touchLogin(nextSession.user);
        if (active) await loadProfile(nextSession.user);
      }
    });
    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, [loadProfile]);

  const isUsernameTaken = useCallback(async (username: string, excludeUserId?: string) => {
    const { taken } = await checkUsernameTaken(username, excludeUserId);
    return taken;
  }, []);

  // Manual signup: one form (names + email + username + password), then a
  // REAL Supabase confirmation LINK. Role is chosen only after verification.
  const signUpWithLink = useCallback(async (input: { firstName: string; lastName: string; email: string; username: string; password: string; captchaToken?: string }): Promise<LinkSignupResult> => {
    const firstName = input.firstName.trim();
    const lastName = input.lastName.trim();
    const email = input.email.trim();
    const username = input.username.trim();
    if (!firstName) return { profile: null, error: "First name is required.", needsEmailConfirmation: false, email, emailExists: false };
    if (!lastName) return { profile: null, error: "Last name is required.", needsEmailConfirmation: false, email, emailExists: false };
    if (!isValidEmailFormat(email)) return { profile: null, error: "Please enter a valid email address.", needsEmailConfirmation: false, email, emailExists: false };
    const usernameCheck = validateUsername(username);
    if (!usernameCheck.ok) return { profile: null, error: usernameCheck.error, needsEmailConfirmation: false, email, emailExists: false };
    if (!input.password || input.password.length < 8) return { profile: null, error: "Password must be at least 8 characters.", needsEmailConfirmation: false, email, emailExists: false };

    const { taken, checkFailed } = await checkUsernameTaken(username);
    if (!checkFailed && taken) return { profile: null, error: "Username already exists. Please choose another username.", needsEmailConfirmation: false, email, emailExists: false };

    const fullName = `${firstName} ${lastName}`.trim();
    const { data, error } = await supabase.auth.signUp({
      email,
      password: input.password,
      options: {
        // The confirmation link brings people back to this site (not the
        // Supabase "Site URL" default), where they are signed in. From a
        // local dev server it is the deployed site, so phones can open it.
        emailRedirectTo: emailCallbackUrl(),
        data: { first_name: firstName, last_name: lastName, username, full_name: fullName, email },
        ...(input.captchaToken ? { captchaToken: input.captchaToken } : {}),
      },
    });
    if (error) {
      const friendly = friendlyAuthError(error.message);
      const exists = friendly === "An account already exists with this email.";
      return { profile: null, error: exists ? "An account already exists with this email." : friendly, needsEmailConfirmation: false, email, emailExists: exists };
    }
    if (data.user && data.session) {
      // Email confirmation is OFF: session is live. Profile stays incomplete
      // (no role yet) and setup continues.
      const { profile: created, error: profileErr } = await ensureProfile(data.user);
      setProfile(created);
      setProfileError(created ? "" : profileErr);
      return { profile: created, error: profileErr, needsEmailConfirmation: false, email, emailExists: false };
    }
    // Supabase hides "this email is already registered" by returning a user
    // with no identities and sending no email. Say it plainly instead.
    if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
      return { profile: null, error: "An account already exists with this email.", needsEmailConfirmation: false, email, emailExists: true };
    }
    // Email confirmation ON: Supabase sent the real verification link.
    return { profile: null, error: "", needsEmailConfirmation: true, email, emailExists: false };
  }, []);

  const signInWithIdentifier = useCallback(async (input: { identifier: string; password: string; captchaToken?: string }): Promise<PasswordSignInResult> => {
    const identifier = input.identifier.trim();
    if (!identifier) return { profile: null, error: "Enter your username or Gmail.", email: "", needsEmailConfirmation: false };
    if (!input.password) return { profile: null, error: "Incorrect username/Gmail or password.", email: "", needsEmailConfirmation: false };
    // Username: let the server sign in (never exposes the email).
    if (!identifier.includes("@")) {
      if (!validateUsername(identifier).ok) return { profile: null, error: "Incorrect username/Gmail or password.", email: "", needsEmailConfirmation: false };
      const server = await signInWithUsernameOnServer(identifier, input.password, input.captchaToken);
      if (server) {
        if ("error" in server) return { profile: null, error: server.error, email: "", needsEmailConfirmation: server.needsEmailConfirmation };
        const { data: sessionData } = await supabase.auth.getSession();
        const signedIn = sessionData.session;
        if (!signedIn?.user) return { profile: null, error: "Unable to complete the request. Please try again.", email: "", needsEmailConfirmation: false };
        setSession(signedIn);
        setUser(signedIn.user);
        const { profile: loaded, error: profileErr } = await ensureProfile(signedIn.user);
        setProfile(loaded);
        setProfileError(loaded ? "" : profileErr);
        return { profile: loaded, error: profileErr, email: signedIn.user.email ?? "", needsEmailConfirmation: false };
      }
    }
    let email: string;
    try {
      email = await resolveEmailForIdentifier(identifier);
    } catch (e) {
      return { profile: null, error: e instanceof Error ? e.message : "Unable to complete the request. Please try again.", email: "", needsEmailConfirmation: false };
    }
    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password: input.password,
      ...(input.captchaToken ? { options: { captchaToken: input.captchaToken } } : {}),
    });
    if (error) {
      const msg = (error.message || "").toLowerCase();
      if (msg.includes("email not confirmed") || msg.includes("email not verified") || msg.includes("verify your email")) {
        return { profile: null, error: "Please verify your email before signing in.", email, needsEmailConfirmation: true };
      }
      if (msg.includes("captcha")) return { profile: null, error: "Please finish the security check, then try again.", email: "", needsEmailConfirmation: false };
      return { profile: null, error: "Incorrect username/Gmail or password.", email: "", needsEmailConfirmation: false };
    }
    if (!data.user || !data.session) return { profile: null, error: "Unable to complete the request. Please try again.", email: "", needsEmailConfirmation: false };
    setSession(data.session);
    setUser(data.user);
    const { profile: loaded, error: profileErr } = await ensureProfile(data.user);
    setProfile(loaded);
    setProfileError(loaded ? "" : profileErr);
    // last_login_at is recorded by the SIGNED_IN listener (touchLogin).
    return { profile: loaded, error: profileErr, email, needsEmailConfirmation: false };
  }, []);

  const resendSignupConfirmation = useCallback(async (email: string, captchaToken?: string) => {
    const { error } = await supabase.auth.resend({
      type: "signup",
      email: email.trim(),
      options: { emailRedirectTo: emailCallbackUrl(), ...(captchaToken ? { captchaToken } : {}) },
    });
    if (error) return { error: friendlyAuthError(error.message) };
    return { error: "" };
  }, []);

  const resetPassword = useCallback(async (email: string, captchaToken?: string) => {
    const trimmed = email.trim();
    if (!isValidEmailFormat(trimmed)) return { error: "Please enter a valid email address.", sent: false };
    const key = trimmed.toLowerCase();
    const running = resetsInFlight.get(key);
    if (running) return running;
    const request = (async () => {
      const { error } = await supabase.auth.resetPasswordForEmail(trimmed, {
        // Bring the link back to this site, where /reset-password asks for the
        // new password (without this the link only signed people in).
        redirectTo: resetRedirectUrl(),
        ...(captchaToken ? { captchaToken } : {}),
      });
      if (error) return { error: friendlyAuthError(error.message), sent: false };
      return { error: "", sent: true };
    })();
    resetsInFlight.set(key, request);
    try {
      return await request;
    } finally {
      resetsInFlight.delete(key);
    }
  }, []);

  const signInWithGoogle = useCallback(async () => {
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        // Always show Google's account chooser instead of silently using
        // the currently signed-in browser account.
        queryParams: { prompt: "select_account" },
        redirectTo: `${window.location.origin}/auth/callback`,
      },
    });
    if (error) return { error: friendlyAuthError(error.message) };
    return { error: "" };
  }, []);

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
    clearPersonalCaches();
    setSession(null);
    setUser(null);
    setProfile(null);
    setProfileError("");
  }, []);

  const refreshProfile = useCallback(async () => {
    if (user) await loadProfile(user);
  }, [user, loadProfile]);

  // Dev-only Supabase error logging for setup diagnosis.
  // Never logs secrets: only message/code/details/hint (no passwords, tokens).
  function logSetupError(stage: string, error: { message?: string; code?: string; details?: string | null; hint?: string | null } | null | undefined) {
    if (!import.meta.env.DEV || !error) return;
    // eslint-disable-next-line no-console
    console.error(`[account-setup:${stage}]`, {
      message: error.message ?? "",
      code: (error as { code?: string }).code ?? "",
      details: error.details ?? "",
      hint: error.hint ?? "",
    });
  }

  function setupErrorFor(
    error: { message?: string; code?: string } | null | undefined,
  ): { error: string; code: "username" | "permission" | "constraint" | "migration" | "" } {
    const msg = (error?.message || "").toLowerCase();
    const code = (error as { code?: string } | null)?.code ?? "";
    if (code === "23505" || msg.includes("duplicate") || msg.includes("unique") || msg.includes("already exists")) {
      return { error: "Username already exists. Please choose another username.", code: "username" };
    }
    if (code === "42501" || msg.includes("permission denied") || msg.includes("not allowed") || msg.includes("policy")) {
      return { error: "Unable to save your account because of a database permission error.", code: "permission" };
    }
    if (code === "23514" || msg.includes("check constraint") || msg.includes("violates check")) {
      return { error: "Unable to save the selected account type because of a database rule. Please contact an administrator.", code: "constraint" };
    }
    if (isMissingColumnError(error?.message ?? "")) {
      return { error: "Account setup is unavailable right now. Please contact an administrator.", code: "migration" };
    }
    return { error: "Unable to create your account. Please try again.", code: "" };
  }

  const completeOnboarding = useCallback(
    async (input: { firstName: string; lastName: string; username: string; accountType: AccountType; departmentName?: string }) => {
      const fail = (error: string, code: "session" | "username" | "permission" | "constraint" | "migration" | "") =>
        ({ profile: null as Profile | null, error, code });
      const firstName = input.firstName.trim();
      const lastName = input.lastName.trim();
      const username = input.username.trim();
      // Always use the currently authenticated user (never a stale id).
      const { data: authData, error: authError } = await supabase.auth.getUser();
      const authUser = authData?.user ?? null;
      if (authError || !authUser) {
        logSetupError("getUser", authError ? { message: authError.message } : { message: "no authenticated user" });
        return fail("Your session has expired. Please sign in again.", "session");
      }
      if (!firstName) return fail("First name is required.", "");
      if (!lastName) return fail("Last name is required.", "");
      const usernameCheck = validateUsername(username);
      if (!usernameCheck.ok) return fail(usernameCheck.error, "");
      if (input.accountType !== "admin" && input.accountType !== "instructor") return fail("Please select an account type.", "");
      // Self-service onboarding never grants admin privileges. Choosing Admin
      // only files a department-head REQUEST (see request_department_head);
      // power arrives later through the trusted app_metadata claim, written by
      // the database when the top admin approves.
      const requestedDepartment = (input.departmentName ?? "").replace(/\s+/g, " ").trim();
      if (input.accountType === "admin" && requestedDepartment.length < 2) {
        return fail("Enter the department you will manage.", "");
      }
      // Case-insensitive uniqueness, excluding the current user's own row.
      const { taken, checkFailed } = await checkUsernameTaken(username, authUser.id);
      if (!checkFailed && taken) return fail("Username already exists. Please choose another username.", "username");
      const fullName = `${firstName} ${lastName}`.trim();
      // The selected role is saved directly: admin stays admin, instructor
      // stays instructor. No placeholder role, no approval state.
      const payload: Record<string, unknown> = {
        first_name: firstName,
        last_name: lastName,
        full_name: fullName,
        username,
        email: authUser.email ?? profile?.email ?? "",
        role: input.accountType,
        onboarding_completed: true,
        updated_at: new Date().toISOString(),
      };
      // Check whether this user's profile row already exists, then UPDATE
      // it; only INSERT when there is genuinely no row (same auth.users.id).
      const { data: existingRow, error: lookupError } = await supabase
        .from("profiles")
        .select("id")
        .eq("id", authUser.id)
        .maybeSingle();
      if (lookupError) {
        logSetupError("lookup", lookupError);
        const mapped = setupErrorFor(lookupError);
        return fail(mapped.error, mapped.code);
      }
      const write = existingRow
        ? await supabase.from("profiles").update(payload).eq("id", authUser.id).select(FULL_SELECT).maybeSingle()
        : await supabase.from("profiles").insert({ id: authUser.id, ...payload }).select(FULL_SELECT).maybeSingle();
      if (write.error) {
        logSetupError(existingRow ? "update" : "insert", write.error);
        // A duplicate detected at write time is almost always the username
        // (re-check to avoid blaming the wrong field).
        const msg = (write.error.message || "").toLowerCase();
        const code = (write.error as { code?: string }).code ?? "";
        if (code === "23505" || msg.includes("duplicate") || msg.includes("unique") || msg.includes("already exists")) {
          const recheck = await checkUsernameTaken(username, authUser.id);
          if (!recheck.checkFailed && recheck.taken) {
            return fail("Username already exists. Please choose another username.", "username");
          }
        }
        const mapped = setupErrorFor(write.error);
        return fail(mapped.error, mapped.code);
      }
      if (!write.data) {
        // No error but no row (e.g. RLS filtered the write): do not pretend.
        logSetupError(existingRow ? "update" : "insert", { message: "no row returned" });
        return fail("Unable to save your account because of a database permission error.", "permission");
      }
      const next = write.data as Profile;
      if (input.accountType === "admin") {
        try {
          await requestDepartmentHead(requestedDepartment);
        } catch (requestError) {
          logSetupError("admin-request", { message: requestError instanceof Error ? requestError.message : "request failed" });
          return fail(requestError instanceof Error ? requestError.message : "Could not send your request. Please try again.", "");
        }
      }
      setProfile(next);
      setProfileError("");
      // Best-effort sync of newer bookkeeping columns (ignored when the
      // migration adding them has not run yet): never blocks setup.
      try {
        await supabase
          .from("profiles")
          .update({
            last_login_at: new Date().toISOString(),
            email_verified: !!authUser.email_confirmed_at,
            auth_provider: (typeof authUser.app_metadata?.provider === "string" && (authUser.app_metadata.provider as string)) || "email",
          })
          .eq("id", authUser.id);
      } catch {
        // Bookkeeping must never break account setup.
      }
      return { profile: next, error: "", code: "" as const };
    },
    [profile],
  );

  const onboardingCompleted = useMemo(() => isProfileComplete(profile), [profile]);
  const needsOnboarding = useMemo(() => !initializing && !!user && !!profile && !isProfileComplete(profile), [initializing, user, profile]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      session,
      profile,
      role: profile?.role ?? null,
      isAdmin: isTrustedAdmin(user),
      initializing,
      profileError,
      onboardingCompleted,
      needsOnboarding,
      signUpWithLink,
      signInWithIdentifier,
      resendSignupConfirmation,
      resetPassword,
      signInWithGoogle,
      signOut,
      refreshProfile,
      isUsernameTaken,
      completeOnboarding,
    }),
    [user, session, profile, initializing, profileError, onboardingCompleted, needsOnboarding, signUpWithLink, signInWithIdentifier, resendSignupConfirmation, resetPassword, signInWithGoogle, signOut, refreshProfile, isUsernameTaken, completeOnboarding],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used within AuthProvider");
  return context;
}
