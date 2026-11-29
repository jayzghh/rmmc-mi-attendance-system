import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  ChartBar,
  IdentificationCard,
  LockKey,
  SignOut,
  SlidersHorizontal,
  UserCircle,
} from "@phosphor-icons/react";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/lib/supabase";
import { normalizeTheme, revealThemeChange, themeKey, usePref, type ThemeChoice } from "@/lib/preferences";
import { usePerson } from "@/lib/usePeople";
import { mirrorToLegacy, type Person } from "@/lib/people";
import { adminDepartmentId, isTopAdminUser, useDepartmentName, homeDepartmentId } from "@/lib/departments";
import { DEFAULT_ABSENCE_RULES, readAbsenceRules, saveAbsenceRules } from "@/lib/attendance-report";
import { attendanceThresholdKey, defaultAttendanceThreshold } from "@/lib/admin-data";
import { maskEmail, validateUsername } from "@shared/api";
import { checkNewPassword, passwordReady } from "@/lib/password-recovery";
import EditProfileDialog from "@/components/profile/EditProfileDialog";
import NewPasswordFields from "@/components/profile/NewPasswordFields";
import { Avatar } from "@/components/profile/ProfileView";
import Turnstile from "@/components/Turnstile";

type Section = "account" | "security" | "attendance" | "preferences" | "about";

const TURNSTILE_SITE_KEY = (import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined) || "";

function fmt(value?: string | null): string {
  if (!value) return "—";
  const t = Date.parse(value);
  return Number.isNaN(t) ? "—" : new Date(t).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

function SectionTitle({ title, hint }: { title: string; hint: string }) {
  return (
    <div className="pb-1">
      <h2 className="font-head text-[26px] font-extrabold leading-tight reg-ink">{title}</h2>
      <p className="mt-1 text-[15px] reg-ink-2">{hint}</p>
    </div>
  );
}

/** One fact on a line: label on the left, value on the right. */
function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 px-6 py-4 text-sm">
      <span className="reg-muted">{label}</span>
      <span className="min-w-0 text-right reg-ink">{children}</span>
    </div>
  );
}

const field = "mt-1.5 h-11 w-full rounded-xl border border-[#e4e0d9] bg-white px-3 text-sm text-[#1b1f3b] outline-none placeholder:text-[#b3aea6] focus:border-[#3f51c5] focus:ring-4 focus:ring-[#3f51c5]/10";

/**
 * Settings: a list of sections on the left, the chosen one on the right.
 * Only settings that really work are shown.
 */
export default function SettingsCenter({ role, legacyKey, legacyEvent, sidebarKey }: { role: "admin" | "instructor"; legacyKey: string; legacyEvent: string; sidebarKey: string }) {
  const { user, profile, signOut, refreshProfile } = useAuth();
  const queryClient = useQueryClient();
  const person = usePerson(user?.id ?? null);
  const [section, setSection] = useState<Section>(() => {
    const wanted = new URLSearchParams(window.location.search).get("s");
    return (["account", "security", "attendance", "preferences", "about"] as Section[]).includes(wanted as Section) ? (wanted as Section) : "account";
  });
  const [editing, setEditing] = useState(false);
  const isAdmin = role === "admin";
  const topAdmin = isTopAdminUser(user);
  const deptName = useDepartmentName(adminDepartmentId(user) ?? homeDepartmentId(user) ?? profile?.department_id ?? null);
  const roleName = isAdmin ? (topAdmin ? "Super admin" : "Department head") : "Instructor";

  const menu: Array<{ id: Section; label: string; hint: string; icon: typeof UserCircle }> = [
    { id: "account", label: "Account", hint: "Name, photo, username", icon: UserCircle },
    { id: "security", label: "Password and security", hint: "Password, forgot password, sign-in", icon: LockKey },
    ...(isAdmin ? [{ id: "attendance" as const, label: "Attendance rules", hint: "Absence limit, target", icon: ChartBar }] : []),
    { id: "preferences", label: "Preferences", hint: "Dark mode, menu, Hoot", icon: SlidersHorizontal },
    { id: "about", label: "About this account", hint: "Role, department, connection", icon: IdentificationCard },
  ];

  const onSaved = (saved: Person) => {
    queryClient.setQueryData(["person", saved.id], saved);
    void queryClient.invalidateQueries({ queryKey: ["people"] });
    mirrorToLegacy(legacyKey, legacyEvent, saved);
    void refreshProfile();
  };

  const providers = (user?.app_metadata?.providers as string[] | undefined) ?? [profile?.auth_provider ?? "email"];
  const googleOnly = providers.includes("google") && !providers.includes("email");
  const email = profile?.email || user?.email || "";

  return (
    <main className="px-4 py-6 sm:px-8 sm:py-8">
      <div className="mx-auto grid max-w-6xl items-start gap-6 lg:grid-cols-[280px_minmax(0,1fr)] lg:gap-8">
        <nav aria-label="Settings" className="lg:sticky lg:top-24">
          <h1 className="font-head px-1 text-[30px] font-extrabold leading-tight reg-ink">Settings</h1>
          <div className="-mx-1 mt-4 flex gap-1 overflow-x-auto px-1 pb-1 lg:flex-col lg:overflow-visible">
            {menu.map((m) => {
              const Icon = m.icon;
              const on = section === m.id;
              return (
                <button
                  key={m.id}
                  onClick={() => setSection(m.id)}
                  aria-current={on ? "page" : undefined}
                  className={`flex shrink-0 items-center gap-3 rounded-2xl px-3 py-2.5 text-left transition lg:w-full ${on ? "reg-sheet" : "hover:bg-[#f4f2ee]"}`}
                >
                  <Icon size={20} weight={on ? "fill" : "regular"} className={on ? "text-[#3f51c5]" : "reg-muted"} />
                  <span className="min-w-0">
                    <b className={`block whitespace-nowrap text-sm ${on ? "reg-ink" : "reg-ink-2"}`}>{m.label}</b>
                    <span className="hidden truncate text-xs reg-muted lg:block">{m.hint}</span>
                  </span>
                </button>
              );
            })}
            <button onClick={() => void signOut()} className="flex shrink-0 items-center gap-3 rounded-2xl px-3 py-2.5 text-left text-sm font-semibold hover:bg-[#fbf1ee] lg:mt-3 lg:w-full" style={{ color: "var(--reg-missed)" }}>
              <SignOut size={20} /> Sign out
            </button>
          </div>
        </nav>

        <section className="min-w-0 space-y-5">
          {section === "account" && (
            <>
              <SectionTitle title="Account" hint="Who you are in the system. Your photo and name show on classes, messages and reports." />
              <div className="reg-sheet p-6">
                {person.data ? (
                  <div className="flex flex-wrap items-center gap-5">
                    <Avatar person={person.data} size={76} />
                    <div className="min-w-0 flex-1">
                      <p className="font-head text-[22px] font-extrabold leading-tight reg-ink">{person.data.full_name || "No name yet"}</p>
                      <p className="mt-0.5 text-sm reg-ink-2">{person.data.username ? `@${person.data.username}` : "No username"}, {roleName}{deptName ? ` in ${deptName}` : ""}</p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Link to={isAdmin ? "/admin/profile" : "/instructor/profile"} className="btn btn-secondary">View my profile</Link>
                      <button onClick={() => setEditing(true)} className="btn btn-primary">Edit name and photo</button>
                    </div>
                  </div>
                ) : (
                  <p className="text-sm reg-muted">{person.isLoading ? "Loading…" : "Couldn't load your account."}</p>
                )}
              </div>
              {user && <UsernameCard userId={user.id} current={profile?.username ?? null} onChanged={() => { void refreshProfile(); void queryClient.invalidateQueries({ queryKey: ["person", user.id] }); void queryClient.invalidateQueries({ queryKey: ["people"] }); }} />}
              <div className="reg-sheet divide-y divide-[#f1eee9]">
                <Fact label="Full name">{profile?.full_name || "—"}</Fact>
                <Fact label="Gmail">{email || "—"}</Fact>
                <Fact label="Bio"><span className="block max-w-[420px] truncate">{person.data?.bio || "—"}</span></Fact>
              </div>
              <p className="px-1 text-xs reg-muted">Your Gmail is how the school reaches you and how you reset a forgotten password, so it can't be changed here.</p>
              {person.data && <EditProfileDialog person={person.data} open={editing} onOpenChange={setEditing} onSaved={onSaved} />}
            </>
          )}

          {section === "security" && (
            <>
              <SectionTitle title="Password and security" hint="Keep your account yours: change your password, get a reset link, and see how you sign in." />
              <PasswordChange email={email} username={profile?.username ?? null} googleOnly={googleOnly} />
              {!googleOnly && <ForgotPassword email={email} />}
              <div className="reg-sheet">
                <div className="px-6 pb-2 pt-5">
                  <b className="font-head text-[17px] reg-ink">How you sign in</b>
                  <p className="mt-0.5 text-[13px] reg-muted">Any of these opens the same account.</p>
                </div>
                <div className="divide-y divide-[#f1eee9]">
                  <Fact label="Username and password">{profile?.username ? <><b>@{profile.username}</b>{googleOnly ? <span className="reg-muted"> (add a password first)</span> : null}</> : <span className="reg-muted">No username yet</span>}</Fact>
                  <Fact label="Gmail and password">{googleOnly ? <span className="reg-muted">No password yet</span> : <b>{email}</b>}</Fact>
                  <Fact label="Google">{providers.includes("google") ? <b style={{ color: "var(--reg-taken)" }}>Connected</b> : <span className="reg-muted">Not used</span>}</Fact>
                </div>
              </div>
              <div className="reg-sheet divide-y divide-[#f1eee9]">
                <Fact label="Last sign-in">{fmt(profile?.last_login_at || user?.last_sign_in_at)}</Fact>
                <Fact label="Gmail confirmed">{user?.email_confirmed_at ? fmt(user.email_confirmed_at) : <span style={{ color: "var(--reg-wait)" }}>Not yet</span>}</Fact>
                <Fact label="Account created">{fmt(profile?.created_at)}</Fact>
              </div>
              <SignOutEverywhere />
            </>
          )}

          {section === "attendance" && isAdmin && <AttendanceRules />}

          {section === "preferences" && <Preferences sidebarKey={sidebarKey} userId={user?.id ?? ""} />}

          {section === "about" && (
            <>
              <SectionTitle title="About this account" hint="What this account is allowed to do." />
              <div className="reg-sheet divide-y divide-[#f1eee9]">
                <Fact label="Role"><b>{roleName}</b></Fact>
                <Fact label="Department"><b>{deptName || (topAdmin ? "Every department (view)" : "Not set yet")}</b></Fact>
                <Fact label="What you can change"><span className="block max-w-[460px] reg-ink-2">{isAdmin ? (topAdmin ? `Data in ${deptName || "your home department"}; other departments are view only` : "Classes, students and records in your department") : "Attendance of the classes assigned to you"}</span></Fact>
                <Fact label="Member since">{fmt(profile?.created_at)}</Fact>
                <DbCheck />
              </div>
            </>
          )}
        </section>
      </div>
    </main>
  );
}

/** Change the username used to sign in. Checks the rules and that nobody else has it while you type. */
function UsernameCard({ userId, current, onChanged }: { userId: string; current: string | null; onChanged: () => void }) {
  const { isUsernameTaken } = useAuth();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(current ?? "");
  const [state, setState] = useState<{ kind: "idle" | "checking" | "free" | "taken" | "invalid" | "same" | "error"; text: string }>({ kind: "idle", text: "" });
  const [busy, setBusy] = useState(false);
  const next = value.trim().toLowerCase();

  useEffect(() => {
    if (!editing) return;
    if (!next) return setState({ kind: "idle", text: "" });
    if (next === (current ?? "").toLowerCase()) return setState({ kind: "same", text: "That's your username now." });
    const rule = validateUsername(next);
    if (!rule.ok) return setState({ kind: "invalid", text: rule.error });
    setState({ kind: "checking", text: "Checking…" });
    let stale = false;
    const t = window.setTimeout(async () => {
      try {
        const taken = await isUsernameTaken(next, userId);
        if (!stale) setState(taken ? { kind: "taken", text: `@${next} is already taken.` } : { kind: "free", text: `@${next} is free.` });
      } catch {
        if (!stale) setState({ kind: "error", text: "Couldn't check right now. You can still try to save." });
      }
    }, 400);
    return () => {
      stale = true;
      window.clearTimeout(t);
    };
  }, [next, editing, current, userId, isUsernameTaken]);

  const save = async () => {
    if (busy || !(state.kind === "free" || state.kind === "error")) return;
    setBusy(true);
    const { error } = await supabase.from("profiles").update({ username: next }).eq("id", userId);
    if (error) {
      setBusy(false);
      if (String((error as { code?: string }).code) === "23505") return setState({ kind: "taken", text: `@${next} is already taken.` });
      return toast.error(error.message || "Couldn't change your username.");
    }
    // Keep the sign-up copy in step (not required for signing in).
    await supabase.auth.updateUser({ data: { username: next } }).catch(() => undefined);
    setBusy(false);
    setEditing(false);
    toast.success(`Your username is now @${next}`, { description: "Use it the next time you sign in." });
    onChanged();
  };

  const tone = state.kind === "free" ? "var(--reg-taken)" : state.kind === "taken" || state.kind === "invalid" ? "var(--reg-missed)" : "var(--reg-muted)";
  return (
    <div className="reg-sheet p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <b className="font-head text-[17px] reg-ink">Username</b>
          <p className="mt-0.5 text-[13px] reg-muted">You sign in with it, and people find you by it.</p>
        </div>
        {!editing && (
          <div className="flex items-center gap-3">
            <span className="font-head text-lg font-bold reg-ink">{current ? `@${current}` : "Not set"}</span>
            <button onClick={() => { setValue(current ?? ""); setEditing(true); }} className="btn btn-secondary">Change</button>
          </div>
        )}
      </div>
      {editing && (
        <form className="mt-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <label className="block text-[13px] font-semibold reg-ink-2">
            New username
            <span className="mt-1.5 flex h-11 items-center rounded-xl border border-[#e4e0d9] bg-white pl-3 focus-within:border-[#3f51c5] focus-within:ring-4 focus-within:ring-[#3f51c5]/10">
              <span className="text-sm text-[#a19c94]">@</span>
              <input value={value} onChange={(e) => setValue(e.target.value.replace(/\s/g, ""))} maxLength={30} autoFocus autoComplete="username" spellCheck={false} className="bare-input h-full min-w-0 flex-1 bg-transparent px-1 text-sm text-[#1b1f3b] outline-none" />
            </span>
          </label>
          <p className="mt-2 min-h-[20px] text-[13px] font-semibold" style={{ color: tone }} aria-live="polite">{state.text}</p>
          <p className="text-xs reg-muted">3 to 30 letters, numbers, periods or underscores. Your old username stops working right away.</p>
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" onClick={() => setEditing(false)} className="btn btn-quiet">Cancel</button>
            <button type="submit" disabled={busy || !(state.kind === "free" || state.kind === "error")} className="btn btn-primary">{busy ? "Saving…" : "Save username"}</button>
          </div>
        </form>
      )}
    </div>
  );
}

/** Change (or add) the password. Asks for the current one first, so nobody at an unlocked screen can change it. */
function PasswordChange({ email, username, googleOnly }: { email: string; username: string | null; googleOnly: boolean }) {
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState("");
  const [pw, setPw] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [captcha, setCaptcha] = useState<string | null>(null);
  const [captchaKey, setCaptchaKey] = useState(0);
  const checks = checkNewPassword(pw, again, username);
  const needsCurrent = !googleOnly;
  const ready = passwordReady(checks) && (!needsCurrent || current.length > 0) && (!needsCurrent || !TURNSTILE_SITE_KEY || !!captcha);

  const reset = () => {
    setOpen(false);
    setCurrent("");
    setPw("");
    setAgain("");
    setError("");
  };

  const save = async () => {
    if (!ready || busy) return;
    setBusy(true);
    setError("");
    if (needsCurrent) {
      const { error: wrong } = await supabase.auth.signInWithPassword({ email, password: current, ...(captcha ? { options: { captchaToken: captcha } } : {}) });
      setCaptcha(null);
      setCaptchaKey((k) => k + 1);
      if (wrong) {
        setBusy(false);
        return setError(/captcha/i.test(wrong.message) ? "Please finish the security check, then try again." : /invalid/i.test(wrong.message) ? "That isn't your current password. Try again, or get a reset link below." : wrong.message);
      }
      if (current === pw) {
        setBusy(false);
        return setError("The new password is the same as the current one.");
      }
    }
    const { error: failed } = await supabase.auth.updateUser({ password: pw });
    setBusy(false);
    if (failed) return setError(/different from the old/i.test(failed.message) ? "Choose a password you haven't used for this account." : failed.message || "Couldn't save the password.");
    toast.success(googleOnly ? "Password added" : "Password changed", { description: `Sign in with ${username ? `@${username}` : "your username"} or your Gmail and the new password.` });
    reset();
  };

  return (
    <div className="reg-sheet p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="max-w-xl">
          <b className="font-head text-[17px] reg-ink">{googleOnly ? "Add a password" : "Password"}</b>
          <p className="mt-0.5 text-[13px] reg-muted">
            {googleOnly ? `You sign in with Google. Add a password to also sign in with ${username ? `@${username}` : "your username"} or your Gmail.` : "Change it any time. You'll need your current password."}
          </p>
        </div>
        {!open && <button onClick={() => setOpen(true)} className="btn btn-primary">{googleOnly ? "Add a password" : "Change password"}</button>}
      </div>
      {open && (
        <form className="mt-5 space-y-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          {needsCurrent && (
            <label className="block max-w-sm text-[13px] font-semibold reg-ink-2">
              Current password
              <input type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" autoFocus className={field} />
            </label>
          )}
          <NewPasswordFields password={pw} again={again} onPassword={setPw} onAgain={setAgain} username={username} disabled={busy} autoFocus={!needsCurrent} />
          {needsCurrent && TURNSTILE_SITE_KEY && <Turnstile siteKey={TURNSTILE_SITE_KEY} onToken={setCaptcha} resetKey={captchaKey} />}
          {error && <p className="rounded-xl px-3 py-2.5 text-sm font-semibold" style={{ background: "var(--reg-missed-wash)", color: "var(--reg-missed)" }}>{error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={reset} className="btn btn-quiet">Cancel</button>
            <button type="submit" disabled={!ready || busy} className="btn btn-primary">{busy ? "Saving…" : googleOnly ? "Add password" : "Save new password"}</button>
          </div>
        </form>
      )}
    </div>
  );
}

/** Forgot the current password: email a reset link to the account's Gmail. */
function ForgotPassword({ email }: { email: string }) {
  const { resetPassword } = useAuth();
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [captcha, setCaptcha] = useState<string | null>(null);
  const [captchaKey, setCaptchaKey] = useState(0);
  const [asking, setAsking] = useState(false);
  const send = async () => {
    if (busy) return;
    setBusy(true);
    const result = await resetPassword(email, captcha ?? undefined);
    setBusy(false);
    setCaptcha(null);
    setCaptchaKey((k) => k + 1);
    if (!result.sent) return toast.error(result.error || "Couldn't send the link.");
    setSent(true);
  };
  return (
    <div className="reg-sheet p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="max-w-xl">
          <b className="font-head text-[17px] reg-ink">Forgot your password?</b>
          <p className="mt-0.5 text-[13px] reg-muted">
            {sent
              ? `A reset link is on its way to ${maskEmail(email)}. Open it on your phone or any computer, then choose a new password. It works once and expires after a while.`
              : `We'll email a reset link to ${maskEmail(email)}. The same link works from the sign-in page with "Forgot it?".`}
          </p>
        </div>
        {!sent && !asking && <button onClick={() => (TURNSTILE_SITE_KEY ? setAsking(true) : void send())} disabled={busy || !email} className="btn btn-secondary">{busy ? "Sending…" : "Email me a reset link"}</button>}
        {sent && <button onClick={() => { setSent(false); setAsking(false); }} className="btn btn-quiet">Send again</button>}
      </div>
      {asking && !sent && (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Turnstile siteKey={TURNSTILE_SITE_KEY} onToken={setCaptcha} resetKey={captchaKey} />
          <button onClick={() => void send()} disabled={busy || !captcha} className="btn btn-secondary">{busy ? "Sending…" : "Send the link"}</button>
        </div>
      )}
    </div>
  );
}

function SignOutEverywhere() {
  const [busy, setBusy] = useState(false);
  return (
    <div className="reg-sheet flex flex-wrap items-center justify-between gap-3 p-6 text-sm">
      <div className="max-w-xl">
        <b className="font-head text-[17px] reg-ink">Sign out of every device</b>
        <p className="mt-0.5 text-[13px] reg-muted">Use this if you signed in on a shared or lost computer or phone. You'll sign in again here too.</p>
      </div>
      <button
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          const { error } = await supabase.auth.signOut({ scope: "global" });
          setBusy(false);
          if (error) toast.error(error.message);
        }}
        className="btn btn-secondary"
        style={{ color: "var(--reg-missed)" }}
      >
        {busy ? "Signing out…" : "Sign out everywhere"}
      </button>
    </div>
  );
}

function AttendanceRules() {
  const initial = readAbsenceRules();
  const [maxAbsences, setMaxAbsences] = useState(String(initial.maxAbsences));
  const [maxConsecutive, setMaxConsecutive] = useState(String(initial.maxConsecutive));
  const [target, setTarget] = useState(() => {
    try {
      return localStorage.getItem(attendanceThresholdKey) ?? String(defaultAttendanceThreshold);
    } catch {
      return String(defaultAttendanceThreshold);
    }
  });
  const a = Number(maxAbsences);
  const c = Number(maxConsecutive);
  const t = Number(target);
  const valid = Number.isInteger(a) && a >= 1 && a <= 30 && Number.isInteger(c) && c >= 1 && c <= 30 && Number.isFinite(t) && t >= 1 && t <= 100;
  const save = () => {
    if (!valid) return;
    saveAbsenceRules({ maxAbsences: a, maxConsecutive: c });
    try {
      localStorage.setItem(attendanceThresholdKey, String(Math.round(t * 10) / 10));
    } catch {
      /* ignore */
    }
    toast.success("Attendance rules saved.");
  };
  const field = "mt-1.5 h-10 w-full rounded-[10px] border border-[#e4e0d9] bg-white px-3 text-sm outline-none focus:border-[#3f51c5]";
  return (
    <>
      <SectionTitle title="Attendance rules" hint="How absences and the attendance target are judged across your department." />
      <div className="reg-sheet p-6">
        <b className="font-head text-[17px] reg-ink">Absence limit in each subject</b>
        <p className="mt-1 text-xs leading-5 text-[#77736d]">
          A student who reaches this limit in a subject is shown as <b>Reached limit</b> (may be dropped). One absence before it is a <b>Warning</b>.
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="text-xs font-semibold text-[#4b4a46]">Total absences
            <input type="number" min={1} max={30} value={maxAbsences} onChange={(e) => setMaxAbsences(e.target.value)} className={field} />
          </label>
          <label className="text-xs font-semibold text-[#4b4a46]">Absences in a row
            <input type="number" min={1} max={30} value={maxConsecutive} onChange={(e) => setMaxConsecutive(e.target.value)} className={field} />
          </label>
        </div>
        <p className="mt-2 text-[11px] text-[#8c877f]">School rule: {DEFAULT_ABSENCE_RULES.maxAbsences} absences, or {DEFAULT_ABSENCE_RULES.maxConsecutive} in a row.</p>
      </div>
      <div className="reg-sheet p-6">
        <b className="font-head text-[17px] reg-ink">Attendance target</b>
        <p className="mt-1 text-xs text-[#77736d]">Used on the dashboard, monitoring and analytics pages.</p>
        <label className="mt-3 block max-w-[200px] text-xs font-semibold text-[#4b4a46]">Target rate (%)
          <input type="number" min={1} max={100} value={target} onChange={(e) => setTarget(e.target.value)} className={field} />
        </label>
      </div>
      <div className="flex items-center justify-between gap-3">
        <p className="text-[11px] text-[#8c877f]">Saved in this browser.</p>
        <button onClick={save} disabled={!valid} className="btn btn-primary">Save rules</button>
      </div>
    </>
  );
}

function Toggle({ label, hint, value, onChange }: { label: string; hint: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-4 px-6 py-4">
      <span>
        <b className="block text-sm text-[#1b1f3b]">{label}</b>
        <span className="text-xs text-[#8c877f]">{hint}</span>
      </span>
      <button type="button" role="switch" aria-checked={value} onClick={() => onChange(!value)} className={`relative h-6 w-11 shrink-0 rounded-full transition ${value ? "bg-[#3f51c5]" : "bg-[#d8d4cc]"}`}>
        <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${value ? "left-[22px]" : "left-0.5"}`} />
      </button>
    </label>
  );
}

type BuddyPrefs = { hidden?: boolean; quiet?: boolean; personality?: string };
const normalizeBuddy = (raw: unknown): BuddyPrefs => (raw && typeof raw === "object" ? (raw as BuddyPrefs) : {});

/** A tiny picture of the workspace in each look, so the choice is obvious. */
function ThemeSwatch({ kind }: { kind: "light" | "dark" | "system" }) {
  const light = { page: "#f3f5f9", side: "#20201b", card: "#ffffff", line: "#e3e8f0", ink: "#1d2148", accent: "#4b5bdc" };
  const dark = { page: "#0c0f1d", side: "#090b16", card: "#151a30", line: "#262c4d", ink: "#e9ebf8", accent: "#8f9cff" };
  const half = (t: typeof light) => (
    <>
      <rect width="120" height="76" fill={t.page} />
      <rect width="22" height="76" fill={t.side} />
      <rect x="6" y="10" width="10" height="3" rx="1.5" fill={t.accent} />
      <rect x="6" y="18" width="10" height="2" rx="1" fill="#ffffff" opacity=".35" />
      <rect x="6" y="24" width="10" height="2" rx="1" fill="#ffffff" opacity=".35" />
      <rect x="30" y="10" width="44" height="5" rx="2.5" fill={t.ink} />
      <rect x="30" y="22" width="40" height="44" rx="6" fill={t.card} stroke={t.line} />
      <rect x="76" y="22" width="36" height="20" rx="6" fill={t.card} stroke={t.line} />
      <rect x="76" y="46" width="36" height="20" rx="6" fill={t.card} stroke={t.line} />
      <rect x="36" y="30" width="26" height="3" rx="1.5" fill={t.ink} opacity=".8" />
      <rect x="36" y="38" width="20" height="3" rx="1.5" fill={t.accent} />
      <rect x="82" y="29" width="16" height="4" rx="2" fill={t.accent} />
    </>
  );
  return (
    <svg viewBox="0 0 120 76" className="block h-auto w-full" aria-hidden="true">
      <defs>
        <clipPath id={`swatch-half-${kind}`}>
          <polygon points="60,0 120,0 120,76 40,76" />
        </clipPath>
      </defs>
      {kind === "dark" ? half(dark) : half(light)}
      {kind === "system" && <g clipPath={`url(#swatch-half-${kind})`}>{half(dark)}</g>}
    </svg>
  );
}

function Preferences({ sidebarKey, userId }: { sidebarKey: string; userId: string }) {
  const buddyKey = `rmmc-buddy:${userId || "guest"}`;
  // Every change here is saved and applied right away (no refresh).
  const [collapsed, setCollapsed] = usePref<boolean>(sidebarKey, true, (v) => v !== false);
  const [buddy, setBuddy] = usePref<BuddyPrefs>(buddyKey, {}, normalizeBuddy);
  const [theme, setTheme] = usePref<ThemeChoice>(themeKey(userId), "light", normalizeTheme);
  const setBuddyPart = (patch: Partial<BuddyPrefs>) => setBuddy({ personality: "cheerful", quiet: false, hidden: false, ...buddy, ...patch });
  const choices: Array<{ id: ThemeChoice; label: string; hint: string }> = [
    { id: "light", label: "Light", hint: "Bright and clear" },
    { id: "dark", label: "Dark", hint: "Midnight campus" },
    { id: "system", label: "Match device", hint: "Follows your phone or PC" },
  ];
  return (
    <>
      <SectionTitle title="Preferences" hint="How the workspace looks and behaves on this device." />
      <div className="reg-sheet p-6">
        <b className="font-head block text-[17px] reg-ink">Appearance</b>
        <span className="text-xs text-[#8c877f]">Changes right away, only on this device.</span>
        <div className="mt-4 grid gap-3 sm:grid-cols-3" role="radiogroup" aria-label="Appearance">
          {choices.map((c) => {
            const on = theme === c.id;
            return (
              <button
                key={c.id}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={(e) => revealThemeChange(() => setTheme(c.id), { x: e.clientX, y: e.clientY })}
                className={`pref-theme group overflow-hidden rounded-xl border-2 text-left transition ${on ? "border-[#3f51c5] shadow-[0_0_0_4px_rgba(63,81,197,.14)]" : "border-[#e7e4de] hover:border-[#c9cde8]"}`}
              >
                <ThemeSwatch kind={c.id} />
                <span className="flex items-center justify-between gap-2 px-3 py-2.5">
                  <span>
                    <b className="block text-[13px] text-[#1b1f3b]">{c.label}</b>
                    <span className="text-[11px] text-[#8c877f]">{c.hint}</span>
                  </span>
                  <span aria-hidden="true" className={`grid h-5 w-5 place-items-center rounded-full border-2 ${on ? "border-[#3f51c5] bg-[#3f51c5]" : "border-[#d8d4cc]"}`}>
                    {on && <span className="h-2 w-2 rounded-full bg-white" />}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </div>
      <div className="reg-sheet divide-y divide-[#f1eee9]">
        <Toggle label="Slim menu" hint="Show only icons in the left menu. Hover to open it." value={collapsed} onChange={setCollapsed} />
        <Toggle label="Show Hoot, the campus buddy" hint="The owl on wide screens with reminders from your real data." value={!buddy.hidden} onChange={(v) => setBuddyPart({ hidden: !v })} />
        <Toggle label="Hoot talks by itself" hint="Reminders every minute or so. Turn off for a quiet screen." value={!buddy.quiet} onChange={(v) => setBuddyPart({ quiet: !v })} />
      </div>
      <p className="text-[11px] text-[#8c877f]">Preferences are saved in this browser and apply instantly.</p>
    </>
  );
}

function DbCheck() {
  const db = useQuery({
    queryKey: ["settings", "db-check"],
    queryFn: async () => {
      const started = performance.now();
      const { error } = await supabase.from("departments").select("id", { count: "exact", head: true });
      if (error) throw new Error(error.message);
      return Math.round(performance.now() - started);
    },
    staleTime: 60_000,
    retry: 0,
  });
  return (
    <div className="flex items-center justify-between gap-4 px-6 py-4 text-sm">
      <span className="reg-muted">Database</span>
      {db.isLoading ? <span className="text-[#a19c94]">Checking…</span> : db.error ? <span className="font-bold text-[#9a4532]">Can't reach it <button onClick={() => void db.refetch()} className="ml-1 underline">Check again</button></span> : <span className="font-bold text-[#2f7d4f]">Connected ({db.data} ms)</span>}
    </div>
  );
}

