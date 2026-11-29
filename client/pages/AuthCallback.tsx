import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import AuthLoadingScreen from "@/components/AuthLoadingScreen";
import { dashboardPathFor, isProfileComplete, useAuth } from "@/lib/auth";
import { initialAuthUrl, supabase } from "@/lib/supabase";
import { consumeRecoveryLink, markRecovery } from "@/lib/password-recovery";

const GOOGLE_INTENT_KEY = "google_auth_intent";
const AUTH_NOTICE_KEY = "auth_notice";
const FRESH_WINDOW_MS = 10 * 60 * 1000;

function readGoogleIntent(): "signup" | "login" | null {
  try {
    const value = window.sessionStorage.getItem(GOOGLE_INTENT_KEY);
    window.sessionStorage.removeItem(GOOGLE_INTENT_KEY);
    return value === "signup" ? "signup" : value === "login" ? "login" : null;
  } catch {
    return null;
  }
}

/** What the email link says, read once before Supabase clears the URL. */
function readLinkInfo(): { signupConfirm: boolean; recovery: boolean; linkError: string } {
  try {
    const params = new URLSearchParams(`${initialAuthUrl.hash.replace(/^#/, "")}&${initialAuthUrl.search.replace(/^\?/, "")}`);
    const type = params.get("type");
    const code = params.get("error_code") || params.get("error") || "";
    let linkError = "";
    if (code) {
      linkError = code.includes("expired")
        ? "This email link has expired or was already used. Sign in, or ask for a new link (for a password link, use \"Forgot it?\" on the sign-in page)."
        : (params.get("error_description") || "This link didn't work. Please try again.").replace(/\+/g, " ");
    }
    return { signupConfirm: type === "signup" || type === "email", recovery: type === "recovery", linkError };
  } catch {
    return { signupConfirm: false, recovery: false, linkError: "" };
  }
}

function isFreshTimestamp(value: string | null | undefined): boolean {
  if (!value) return false;
  const time = Date.parse(value);
  return Number.isFinite(time) && Date.now() - time < FRESH_WINDOW_MS;
}

export default function AuthCallback() {
  const navigate = useNavigate();
  const { user, profile, initializing, profileError, signOut } = useAuth();
  const [error, setError] = useState("");
  const [stage, setStage] = useState(0);
  const [leaving, setLeaving] = useState(false);
  const [notFound, setNotFound] = useState(false);
  const [link] = useState(readLinkInfo);
  const [confirmedPanel, setConfirmedPanel] = useState(false);

  useEffect(() => {
    // Supabase parses the OAuth `code` in the URL automatically on load.
    // This keeps the callback functional even if the session lands slightly late.
    supabase.auth.getSession().then(({ error: sessionError }) => {
      if (sessionError) setError("Unable to sign you in. The link may have expired. Please try again.");
    });
  }, []);

  useEffect(() => {
    const t1 = window.setTimeout(() => setStage(1), 900);
    const t2 = window.setTimeout(() => setStage(2), 1800);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, []);

  useEffect(() => {
    if (initializing || leaving || notFound) return;
    if (user && link.recovery) {
      // A password reset link: choose the new password before anything else.
      markRecovery();
      consumeRecoveryLink();
      navigate("/reset-password", { replace: true });
      return;
    }
    if (user && profile) {
      // CENTRAL DECISION POINT: authenticate -> user -> profile ->
      // completeness (+ login/signup intent) -> route. Dashboards only
      // happen after the profile check; incomplete profiles go to
      // onboarding and never to /admin or /instructor directly.
      const intent = readGoogleIntent();
      if (isProfileComplete(profile)) {
        if (intent === "signup") {
          // Duplicate Google signup: this identity already owns a completed
          // account. Do NOT silently enter it and do NOT create another
          // profile. Sign out and send the user to explicit sign-in.
          setLeaving(true);
          signOut().finally(() => {
            try {
              window.sessionStorage.setItem(AUTH_NOTICE_KEY, "exists");
            } catch {
              // Storage unavailable: login still works, notice is skipped.
            }
            navigate("/login", { replace: true });
          });
          return;
        }
        navigate(dashboardPathFor(profile.role), { replace: true });
        return;
      }
      if (intent === "login") {
        // Unknown Google account during LOGIN: this OAuth identity (and its
        // application profile, if just auto-created) is fresh, so it never
        // registered. Sign out so no temporary session remains.
        const userFresh = isFreshTimestamp(user.created_at);
        const profileFresh = isFreshTimestamp(profile.created_at);
        if (userFresh && profileFresh) {
          setLeaving(true);
          signOut().finally(() => setNotFound(true));
          return;
        }
        // Older incomplete profile: the user started setup before. Resume it.
      }
      if (link.signupConfirm) {
        // Came from the confirmation email: say so before moving on.
        setConfirmedPanel(true);
        return;
      }
      navigate("/onboarding", { replace: true });
    }
  }, [initializing, user, profile, signOut, leaving, notFound, navigate, link.signupConfirm, link.recovery]);

  useEffect(() => {
    if (!confirmedPanel) return;
    const t = window.setTimeout(() => navigate("/onboarding", { replace: true }), 3500);
    return () => window.clearTimeout(t);
  }, [confirmedPanel, navigate]);

  if (confirmedPanel) {
    return (
      <div className="grid min-h-screen place-items-center bg-[#faf8f4] p-5">
        <div className="w-full max-w-sm rounded-2xl border border-[#ebe7e1] bg-white p-7 text-center shadow-xl">
          <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-[#e8f5ee] text-2xl text-[#1f7a45]" aria-hidden>✓</span>
          <p className="mt-4 text-xs font-bold uppercase tracking-[0.14em] text-[#1f7a45]">Sign-up successful</p>
          <h2 className="mt-1 font-display text-xl font-bold text-[#10213f]">Your email is confirmed</h2>
          <p className="mt-2 text-sm text-[#77736d]">Your account is ready. Next, choose instructor or admin to finish setting up.</p>
          <button
            onClick={() => navigate("/onboarding", { replace: true })}
            className="mt-5 block w-full rounded-xl bg-[#10213f] py-3 text-sm font-bold text-white transition hover:bg-[#1f5fbf]"
          >
            Continue setup
          </button>
          <p className="mt-2 text-[11px] text-[#a19c94]">Continuing automatically…</p>
        </div>
      </div>
    );
  }

  if (notFound) {
    return (
      <div className="grid min-h-screen place-items-center bg-[#faf8f4] p-5">
        <div className="w-full max-w-sm rounded-2xl border border-[#ebe7e1] bg-white p-6 text-center shadow-xl">
          <h2 className="font-display text-lg font-bold">Account not found</h2>
          <p className="mt-2 text-sm text-[#77736d]">
            This Google account does not have an RMMC-MI account yet. Please sign up first.
          </p>
          <Link to="/register" className="mt-5 block w-full rounded-xl bg-[#3f51c5] py-3 text-sm font-bold text-white transition hover:bg-[#303fae]">
            Go to Sign Up
          </Link>
          <Link to="/login" className="mt-2 block text-xs font-bold text-[#8c877f] transition hover:text-[#3f51c5]">
            Back to login
          </Link>
        </div>
      </div>
    );
  }

  if (!initializing && !user) {
    return (
      <div className="grid min-h-screen place-items-center bg-[#faf8f4] p-5">
        <div className="w-full max-w-sm rounded-2xl border border-[#ebe7e1] bg-white p-6 text-center shadow-xl">
          <h2 className="font-display text-lg font-bold">Sign-in did not complete</h2>
          <p className="mt-2 text-sm text-[#77736d]">{link.linkError || error || "The sign-in was cancelled, or the email link expired or was already used. Sign in again, or ask for a new link."}</p>
          <Link to="/login" className="mt-5 block w-full rounded-xl bg-[#3f51c5] py-3 text-sm font-bold text-white transition hover:bg-[#303fae]">
            Back to login
          </Link>
        </div>
      </div>
    );
  }

  return <AuthLoadingScreen stage={leaving ? 2 : stage} subtitle={profileError || undefined} />;
}
