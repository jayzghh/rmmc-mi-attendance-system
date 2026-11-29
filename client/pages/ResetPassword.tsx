import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { LockKey } from "@phosphor-icons/react";
import Turnstile from "@/components/Turnstile";
import NewPasswordFields from "@/components/profile/NewPasswordFields";
import { dashboardPathFor, isProfileComplete, useAuth } from "@/lib/auth";
import { supabase } from "@/lib/supabase";
import { checkNewPassword, clearRecovery, consumeRecoveryLink, passwordReady } from "@/lib/password-recovery";

const TURNSTILE_SITE_KEY = (import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined) || "";

function friendly(message: string): string {
  if (/different from the old/i.test(message)) return "Choose a password you haven't used for this account.";
  if (/weak|short/i.test(message)) return "That password is too easy to guess. Make it longer, with letters and numbers.";
  if (/session|jwt|expired/i.test(message)) return "This reset link has expired. Ask for a new one below.";
  return message || "Couldn't save the new password. Try again.";
}

/**
 * Where a password reset email lands (via /auth/callback). The link signs the
 * person in; here they choose the new password. Also works as "the link
 * expired, send me another one".
 */
export default function ResetPassword() {
  consumeRecoveryLink();
  const navigate = useNavigate();
  const { user, profile, initializing, resetPassword } = useAuth();
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [captcha, setCaptcha] = useState<string | null>(null);
  const [captchaKey, setCaptchaKey] = useState(0);
  const checks = checkNewPassword(password, again, profile?.username);
  const next = isProfileComplete(profile) ? dashboardPathFor(profile?.role ?? null) : "/onboarding";

  const save = async () => {
    if (!passwordReady(checks) || busy) return;
    setBusy(true);
    setError("");
    const { error: updateError } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (updateError) return setError(friendly(updateError.message));
    clearRecovery();
    setDone(true);
  };

  const sendAgain = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    const result = await resetPassword(email, captcha ?? undefined);
    setBusy(false);
    setCaptcha(null);
    setCaptchaKey((k) => k + 1);
    if (!result.sent) return setError(result.error || "Couldn't send the link. Try again.");
    setSent(true);
  };

  return (
    <main className="grid min-h-screen place-items-center bg-[#faf8f4] px-4 py-10">
      <div className="w-full max-w-lg">
        <Link to="/" className="mb-5 inline-block text-sm font-semibold text-[#57534e] hover:text-[#1b1f3b]">Ramon Magsaysay Memorial Colleges</Link>
        <div className="rounded-[26px] bg-white p-7 shadow-[0_1px_1px_rgba(27,31,59,.06),0_24px_48px_-28px_rgba(27,31,59,.35)] ring-1 ring-[#ece6dc] sm:p-9">
          <span className="grid h-12 w-12 place-items-center rounded-2xl bg-[#1b1f3b] text-white"><LockKey size={24} weight="duotone" /></span>

          {initializing ? (
            <p className="mt-6 text-sm text-[#77736d]">Opening your link…</p>
          ) : done ? (
            <>
              <h1 className="font-head mt-5 text-[28px] font-extrabold leading-tight text-[#1b1f3b]">Your password is changed</h1>
              <p className="mt-2 text-[15px] leading-relaxed text-[#57534e]">
                From now on, sign in with {profile?.username ? <b>@{profile.username}</b> : "your username"} or your Gmail and the new password.
              </p>
              <button onClick={() => navigate(next, { replace: true })} className="btn btn-primary mt-7 h-12 w-full text-sm">Continue</button>
            </>
          ) : user ? (
            <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
              <h1 className="font-head mt-5 text-[28px] font-extrabold leading-tight text-[#1b1f3b]">Choose a new password</h1>
              <p className="mt-2 text-[15px] leading-relaxed text-[#57534e]">For <b className="text-[#1b1f3b]">{user.email}</b>. You'll use it with your username or Gmail.</p>
              <div className="mt-6">
                <NewPasswordFields password={password} again={again} onPassword={setPassword} onAgain={setAgain} username={profile?.username} disabled={busy} autoFocus />
              </div>
              {error && <p className="mt-4 rounded-xl bg-[#fdecea] px-3 py-2.5 text-sm font-semibold text-[#b42318]">{error}</p>}
              <button type="submit" disabled={!passwordReady(checks) || busy} className="btn btn-primary mt-6 h-12 w-full text-sm">{busy ? "Saving…" : "Save new password"}</button>
              <button type="button" onClick={() => { clearRecovery(); navigate(next, { replace: true }); }} className="mt-3 w-full text-center text-[13px] font-semibold text-[#77736d] hover:text-[#1b1f3b]">
                Not now, keep my old password
              </button>
            </form>
          ) : (
            <form onSubmit={(e) => { e.preventDefault(); void sendAgain(); }}>
              <h1 className="font-head mt-5 text-[28px] font-extrabold leading-tight text-[#1b1f3b]">{sent ? "Check your Gmail" : "This reset link has expired"}</h1>
              {sent ? (
                <p className="mt-2 text-[15px] leading-relaxed text-[#57534e]">If an account uses <b>{email}</b>, a new reset link is on its way. Open it on your phone or any computer; it works once and expires after a while.</p>
              ) : (
                <>
                  <p className="mt-2 text-[15px] leading-relaxed text-[#57534e]">Reset links work once and expire after a while. Type the Gmail of your account and we'll send a new one.</p>
                  <label className="mt-6 block text-[13px] font-semibold text-[#4b4a46]">
                    Gmail
                    <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" placeholder="you@gmail.com" className="mt-1.5 h-11 w-full rounded-xl border border-[#e4e0d9] px-3 text-sm text-[#1b1f3b] outline-none focus:border-[#3f51c5] focus:ring-4 focus:ring-[#3f51c5]/10" />
                  </label>
                  {TURNSTILE_SITE_KEY && <div className="mt-4"><Turnstile siteKey={TURNSTILE_SITE_KEY} onToken={setCaptcha} resetKey={captchaKey} /></div>}
                  {error && <p className="mt-4 rounded-xl bg-[#fdecea] px-3 py-2.5 text-sm font-semibold text-[#b42318]">{error}</p>}
                  <button type="submit" disabled={busy || !email.includes("@") || (!!TURNSTILE_SITE_KEY && !captcha)} className="btn btn-primary mt-6 h-12 w-full text-sm">{busy ? "Sending…" : "Send a new link"}</button>
                </>
              )}
              <Link to="/login" className="mt-4 block text-center text-[13px] font-semibold text-[#3f51c5] hover:underline">Back to sign in</Link>
            </form>
          )}
        </div>
      </div>
    </main>
  );
}
