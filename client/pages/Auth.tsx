import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import {
  ArrowLeft,
  ArrowRight,
  EnvelopeSimple,
  Eye,
  EyeSlash,
  GoogleLogo,
  IdentificationBadge,
  LockKey,
  PaperPlaneTilt,
  SignIn,
  UserCirclePlus,
} from "@phosphor-icons/react";
import { dashboardPathFor, isProfileComplete, useAuth } from "@/lib/auth";
import Turnstile from "@/components/Turnstile";
import type { PipMood } from "@/components/auth/Companion3D";
import type { PipStatus } from "@/components/auth/PipCompanion";

const PipCompanion = lazy(() => import("@/components/auth/PipCompanion"));
type CardStatus = "idle" | "scanning" | "present" | "denied";
import { buildUsernameSuggestions, isValidEmailFormat, maskEmail, validateUsername } from "@shared/api";
import { GOOGLE_CLIENT_ID, setupGoogleSignIn, type GoogleSession } from "@/lib/google-identity";
import { TransitionLink, canViewTransition, transitionSettled, useTransitionPage, vt, withViewTransition } from "@/lib/view-transition";
import { supabase } from "@/lib/supabase";
import "@/styles/auth.css";
import { AUTH_CAMPUS_URL, AUTH_PEOPLE_URL, AUTH_SEAL_URL } from "@/lib/auth-assets";

const TURNSTILE_SITE_KEY = (import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined) || "";
const SEAL_URL = AUTH_SEAL_URL;
const CAMPUS_URL = AUTH_CAMPUS_URL;
const PEOPLE_URL = AUTH_PEOPLE_URL;

type Mode = "login" | "signup";

const POKE_LINES = [
  "Hehe, that tickles!",
  "Tip: Google sign-in is the fastest way in.",
  "Forgot your password? Tap \"Forgot it?\" and use your Gmail.",
  "After you sign up, your admin links you to your classes.",
  "I'm Pip, the Blue Phoenix. I never miss a class.",
];

export default function Auth() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, profile: authProfile, initializing, signUpWithLink, isUsernameTaken, signInWithIdentifier, resendSignupConfirmation, resetPassword, signInWithGoogle } = useAuth();
  const [mode, setMode] = useState<Mode>(location.pathname === "/register" ? "signup" : "login");
  const [email, setEmail] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [password, setPassword] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [error, setError] = useState(""); const [info, setInfo] = useState(""); const [focusMode, setFocusMode] = useState(false); const [loading, setLoading] = useState(false); const [googleLoading, setGoogleLoading] = useState(false);
  const [identifier, setIdentifier] = useState(""); const [username, setUsername] = useState(""); const [confirmPassword, setConfirmPassword] = useState(""); const [captchaToken, setCaptchaToken] = useState<string | null>(null); const [captchaResetKey, setCaptchaResetKey] = useState(0); const [suggAvail, setSuggAvail] = useState<Record<string, boolean>>({});
  const [cardStatus, setCardStatus] = useState<CardStatus>("idle");
  const [holdNav, setHoldNav] = useState(false);
  const [googleOnlyHint, setGoogleOnlyHint] = useState(false);
  const [focused, setFocused] = useState("");
  const [poke, setPoke] = useState<{ n: number; until: number }>({ n: -1, until: 0 });
  const [, setTick] = useState(0);
  const [confirmedDone, setConfirmedDone] = useState(false);
  // The 3D companion starts only after the page transition has finished and
  // the browser is idle, so loading it never stutters the slide-in.
  const [pipReady, setPipReady] = useState(false);
  useEffect(() => {
    let alive = true;
    let idle = 0;
    void transitionSettled().then(() => {
      if (!alive) return;
      const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void };
      if (w.requestIdleCallback) idle = w.requestIdleCallback(() => alive && setPipReady(true), { timeout: 1200 });
      else idle = window.setTimeout(() => alive && setPipReady(true), 250);
    });
    return () => {
      alive = false;
      const w = window as Window & { cancelIdleCallback?: (id: number) => void };
      if (w.cancelIdleCallback) w.cancelIdleCallback(idle);
      window.clearTimeout(idle);
    };
  }, []);
  const [verifyCaptcha, setVerifyCaptcha] = useState<string | null>(null); const [verifyCaptchaKey, setVerifyCaptchaKey] = useState(0);
  const [authStep, setAuthStep] = useState<"form" | "verify-email">("form"); const [pendingEmail, setPendingEmail] = useState(""); const [cooldown, setCooldown] = useState(0); const [emailExists, setEmailExists] = useState(false);

  useTransitionPage("auth");
  // Arriving from the home page, the students, the seal and the pressed button
  // travel here; the tabs stay put for the button to land on, and the
  // heading and form settle in just after.
  const [fromHome] = useState(() => typeof document !== "undefined" && document.documentElement.classList.contains("h3-vt-out"));
  const enter = fromHome ? "" : "rx-in";
  const [switched, setSwitched] = useState(false);
  useEffect(() => { setMode(location.pathname === "/register" ? "signup" : "login"); }, [location.pathname]);
  useEffect(() => {
    // Notice left by the OAuth callback (e.g. duplicate Google signup):
    // show it once on the login form. Intent + notice are navigation-only
    // values in tab-scoped storage — never passwords, tokens, or secrets.
    try {
      if (window.sessionStorage.getItem("auth_notice") === "exists") {
        window.sessionStorage.removeItem("auth_notice");
        setMode("login");
        setInfo("An account with this email already exists. Please sign in instead.");
      }
    } catch { /* storage unavailable: login still works, notice is skipped. */ }
  }, []);
  useEffect(() => { if (cooldown <= 0) return; const t = window.setTimeout(() => setCooldown((c) => c - 1), 1000); return () => window.clearTimeout(t); }, [cooldown]);
  const suggestions = mode === "signup" ? buildUsernameSuggestions(firstName, lastName) : [];
  useEffect(() => {
    if (mode !== "signup" || suggestions.length === 0) { setSuggAvail({}); return; }
    let cancelled = false;
    const t = window.setTimeout(async () => {
      const entries = await Promise.all(suggestions.map(async (item) => [item, !(await isUsernameTaken(item))] as const));
      if (!cancelled) setSuggAvail(Object.fromEntries(entries));
    }, 450);
    return () => { cancelled = true; window.clearTimeout(t); };
  }, [mode, firstName, lastName, isUsernameTaken]);

  /* Sign in ⇄ Create account: the form slides like the next card, and the
     address follows (/login, /register) so Back and refresh stay on it. */
  const switchMode = (nextMode: Mode, after?: () => void) => {
    if (nextMode === mode) { after?.(); return; }
    setSwitched(true);
    withViewTransition(
      () => { changeMode(nextMode); after?.(); navigate(nextMode === "signup" ? "/register" : "/login", { replace: true }); },
      { cls: `rx-vt-tab ${nextMode === "signup" ? "rx-vt-fwd" : "rx-vt-back"}`, page: false },
    );
  };
  const changeMode = (nextMode: Mode) => { setCardStatus("idle"); setGoogleOnlyHint(false); setMode(nextMode); setError(""); setInfo(""); setEmailExists(false); setAuthStep("form"); setCooldown(0); setSuggAvail({}); };
  const submitPassword = async (event: React.FormEvent) => {
    event.preventDefault();
    if (loading || googleLoading) return;
    setEmailExists(false);
    if (mode === "login") {
      const id = identifier.trim();
      if (!id || !password) { setError("Enter your username or Gmail and password."); return; }
      if (TURNSTILE_SITE_KEY && !captchaToken) { setError("Please wait for the security check (the box above the button) to finish."); return; }
      setError(""); setInfo(""); setGoogleOnlyHint(false); setLoading(true); setHoldNav(true); setCardStatus("scanning");
      let passed = false;
      try {
        const res = await signInWithIdentifier({ identifier: id, password, captchaToken: captchaToken ?? undefined });
        if (res.needsEmailConfirmation) {
          setCardStatus("idle");
          setPendingEmail(res.email); setAuthStep("verify-email"); setInfo("Please verify your email before signing in.");
          return;
        }
        if (!res.profile) {
          setCardStatus("denied");
          window.setTimeout(() => setCardStatus((c) => (c === "denied" ? "idle" : c)), 3500);
          setError(res.error || "Incorrect username/Gmail or password.");
          setGoogleOnlyHint(true);
          return;
        }
        passed = true;
        setCaptchaResetKey((k) => k + 1); setCaptchaToken(null);
        setCardStatus("present");
        const target = isProfileComplete(res.profile) ? dashboardPathFor(res.profile.role) : "/onboarding";
        // Let the "Present" stamp land, then go in.
        window.setTimeout(() => {
          toast.success("You're in", { description: "Workspace ready.", duration: 1600 });
          navigate(target);
        }, 750);
      } finally {
        setLoading(false);
        if (!passed) setHoldNav(false);
        // A security-check token works once; get a new one for the next try.
        setCaptchaResetKey((k) => k + 1); setCaptchaToken(null);
      }
    } else {
      if (!firstName.trim()) { setError("First name is required."); return; }
      if (!lastName.trim()) { setError("Last name is required."); return; }
      const vu = validateUsername(username.trim());
      if (!vu.ok) { setError(vu.error); return; }
      if (password.length < 8) { setError("Password must be at least 8 characters."); return; }
      if (password !== confirmPassword) { setError("Passwords do not match."); return; }
      if (TURNSTILE_SITE_KEY && !captchaToken) { setError("Please wait for the security check (the box above the button) to finish."); return; }
      setError(""); setInfo(""); setLoading(true);
      try {
        if (await isUsernameTaken(username.trim())) { setError("Username already exists. Please choose another username."); return; }
        const res = await signUpWithLink({ firstName: firstName.trim(), lastName: lastName.trim(), email: email.trim(), username: username.trim(), password, captchaToken: captchaToken ?? undefined });
        if (res.error) {
          setError(res.emailExists ? "An account with this email already exists." : res.error);
          setEmailExists(res.emailExists);
          return;
        }
        setCaptchaResetKey((k) => k + 1); setCaptchaToken(null);
        if (res.needsEmailConfirmation) {
          setPendingEmail(res.email); setAuthStep("verify-email"); setCooldown(45);
          toast.success("Account created", { description: "We sent a verification link to your email.", duration: 2200 });
          return;
        }
        if (!res.profile) { setError("Unable to create your account."); return; }
        toast.success("Account created", { description: "Workspace ready.", duration: 1600 });
        navigate(isProfileComplete(res.profile) ? dashboardPathFor(res.profile.role) : "/onboarding");
      } finally { setLoading(false); setCaptchaResetKey((k) => k + 1); setCaptchaToken(null); }
    }
  };
  const handleResendVerificationEmail = async () => {
    if (cooldown > 0 || loading) return;
    if (TURNSTILE_SITE_KEY && !verifyCaptcha) { setError("Finish the security check first."); return; }
    const { error: resendError } = await resendSignupConfirmation(pendingEmail, verifyCaptcha ?? undefined);
    setVerifyCaptchaKey((k) => k + 1); setVerifyCaptcha(null);
    if (resendError) { setError(resendError); return; }
    setCooldown(45);
    setInfo(`We sent a verification email to ${maskEmail(pendingEmail)}. Please check your inbox and verify your email address before continuing.`);
  };
  // Has the email link been clicked yet (on this PC or on a phone)? We find
  // out by trying to sign in with what was just typed: Supabase refuses with
  // "Email not confirmed" until the link is clicked.
  const [checkingConfirm, setCheckingConfirm] = useState(false);
  const checkConfirmed = async (manual: boolean): Promise<"done" | "waiting" | "stop"> => {
    if (!pendingEmail || !password) {
      if (manual) setError("Go back and sign in with your Gmail and password.");
      return "stop";
    }
    if (manual && TURNSTILE_SITE_KEY && !verifyCaptcha) { setError("Finish the security check first."); return "stop"; }
    if (manual) { setCheckingConfirm(true); setError(""); setInfo(""); }
    const token = manual ? verifyCaptcha : null;
    if (manual) { setVerifyCaptchaKey((k) => k + 1); setVerifyCaptcha(null); }
    try {
      const { data, error: signInError } = await supabase.auth.signInWithPassword({ email: pendingEmail, password, ...(token ? { options: { captchaToken: token } } : {}) });
      if (data?.session) {
        setConfirmedDone(true);
        window.setTimeout(() => navigate("/onboarding", { replace: true }), 2600);
        return "done";
      }
      const msg = (signInError?.message || "").toLowerCase();
      if (msg.includes("not confirmed") || msg.includes("not verified")) {
        if (manual) setError("Not confirmed yet. Open the newest email from us and click the link, then try again.");
        return "waiting";
      }
      if (manual) setError((signInError?.message || "").toLowerCase().includes("captcha") ? "Please finish the security check, then try again." : signInError?.message ? `Couldn't check: ${signInError.message}` : "Couldn't check right now. Try again.");
      return "stop";
    } catch {
      if (manual) setError("Couldn't check right now. Try again.");
      return "waiting";
    } finally {
      if (manual) setCheckingConfirm(false);
    }
  };

  // While the popup is open, check by itself every 10 seconds.
  useEffect(() => {
    // With the security check on, every sign-in needs a fresh token, so the
    // person taps "I clicked the link" instead of the page checking by itself.
    if (TURNSTILE_SITE_KEY || authStep !== "verify-email" || !pendingEmail || !password || confirmedDone) return;
    let stopped = false;
    let tries = 0;
    let timer = 0;
    setHoldNav(true);
    const tick = async () => {
      if (stopped || tries++ > 60) return;
      const result = await checkConfirmed(false);
      if (!stopped && result === "waiting") timer = window.setTimeout(tick, 10000);
    };
    timer = window.setTimeout(tick, 5000);
    return () => { stopped = true; window.clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authStep, pendingEmail, confirmedDone]);

  const backToForm = () => { setAuthStep("form"); setError(""); setInfo(""); setCooldown(0); setConfirmedDone(false); setHoldNav(false); };
  const [sendingReset, setSendingReset] = useState(false);
  const handleForgotPassword = async () => {
    if (sendingReset) return;
    const raw = (mode === "login" ? identifier : email).trim();
    if (!raw.includes("@")) { setError("Enter your Gmail address first, then use Forgot password."); return; }
    if (TURNSTILE_SITE_KEY && !captchaToken) { setError("Please wait for the security check (the box above the button) to finish."); return; }
    setError(""); setInfo(""); setSendingReset(true);
    const { error: resetError, sent } = await resetPassword(raw, captchaToken ?? undefined);
    setSendingReset(false);
    setCaptchaResetKey((k) => k + 1); setCaptchaToken(null);
    if (!sent) setError(resetError || "Unable to send a password reset email. Please try again.");
    else setInfo("If an account exists for this email, a password reset link is on its way. You can open it on your phone or any computer.");
  };
  // ---- In-page Google sign-in (no redirect, no new tab) ----
  const [googleHandoff, setGoogleHandoff] = useState(false);
  const [gisReady, setGisReady] = useState(false);
  const gisRef = useRef<GoogleSession | null>(null);
  const gisButtonRef = useRef<HTMLDivElement>(null);
  const autoPrompted = useRef(false);

  useEffect(() => {
    if (!GOOGLE_CLIENT_ID) return;
    let cancelled = false;
    setGisReady(false);
    setupGoogleSignIn({
      context: mode === "signup" ? "signup" : "signin",
      onBusy: (busy) => setGoogleLoading(busy),
      onError: (message) => { setGoogleLoading(false); setError(message); },
      onSignedIn: () => {
        try { window.sessionStorage.setItem("google_auth_intent", mode === "signup" ? "signup" : "login"); } catch { /* ignore */ }
        setGoogleHandoff(true);
        navigate("/auth/callback", { replace: true });
      },
    })
      .then((session) => {
        if (cancelled) return;
        gisRef.current = session;
        // One button only: Google's own, in English, opens a small Google
        // window on this page (never a new tab).
        setGisReady(true);
        window.setTimeout(() => {
          const box = gisButtonRef.current;
          if (box && !cancelled) session.renderFallback(box, Math.min(400, Math.max(240, box.clientWidth || 320)));
        }, 60);
        // Show Google's account chooser on this page right away (once), so
        // signing in is one tap. It never opens a new tab.
        if (!autoPrompted.current && mode === "login") {
          autoPrompted.current = true;
          void session.prompt();
        }
      })
      .catch(() => { gisRef.current = null; });
    return () => { cancelled = true; gisRef.current?.cancel(); };
  }, [mode, navigate]);

  // Used only when in-page Google sign-in isn't set up: classic redirect.
  const handleGoogle = async () => {
    if (loading || googleLoading) return;
    setError(""); setInfo("");
    try { window.sessionStorage.setItem("google_auth_intent", mode === "signup" ? "signup" : "login"); } catch { /* ignore */ }
    setGoogleLoading(true);
    const { error: googleError } = await signInWithGoogle();
    if (googleError) { setError(googleError); setGoogleLoading(false); }
  };

  if (!initializing && user && authProfile && !googleHandoff && !holdNav) return <Navigate to={isProfileComplete(authProfile) ? dashboardPathFor(authProfile.role) : "/onboarding"} replace />;

  const isLogin = mode === "login";
  // with view transitions the whole form slides as one card (rx-form); without, the parts fade in
  const swap = canViewTransition() ? "" : "rx-swap";
  const poking = poke.until > Date.now();
  const pipMood: PipMood =
    cardStatus === "present" ? "happy"
    : cardStatus === "denied" ? "sad"
    : cardStatus === "scanning" || googleLoading ? "think"
    : poking ? "happy"
    : (focused === "password" || focused === "confirm") ? (showPassword ? "peek" : "shy")
    : focused ? "watch"
    : "idle";
  const pipMessage =
    cardStatus === "present" ? "You're in! Have a good class."
    : cardStatus === "denied" ? (isLogin ? "That didn't match. Made your account with Google? Use the Google button." : "Something's off. Check the red note.")
    : cardStatus === "scanning" ? "Checking…"
    : googleLoading ? "Talking to Google…"
    : poking ? POKE_LINES[poke.n % POKE_LINES.length]
    : focused === "password" || focused === "confirm" ? (showPassword ? "Okay… just a tiny peek." : "I'm not looking!")
    : focused === "identifier" ? "Your username or Gmail goes here."
    : focused === "username" ? "Pick a short name. You can sign in with it."
    : focused === "email" ? "Use the Gmail you check often."
    : !isLogin && firstName.trim() ? `Nice to meet you, ${firstName.trim().split(" ")[0]}!`
    : isLogin ? "Hi, I'm Pip! Sign in and I'll walk you to class." : "New here? I'll help you make an account.";
  const pokePip = () => {
    setPoke((p) => ({ n: p.n + 1, until: Date.now() + 2600 }));
    window.setTimeout(() => setTick((n) => n + 1), 2700);
  };
  const pipStatus: PipStatus = cardStatus !== "idle" ? cardStatus : googleLoading ? "google" : "idle";
  const usernameHint = username.trim() ? validateUsername(username.trim()) : null;

  return (
    <main className="rx-auth min-h-screen lg:grid lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] lg:items-start">
      {authStep === "verify-email" && (
        <div className="fixed inset-0 z-[100] grid place-items-center overflow-y-auto bg-[#10213f]/45 p-5 backdrop-blur-sm">
          {confirmedDone ? (
          <div className="rx-swap w-full max-w-sm rounded-[28px] bg-white p-7 text-center shadow-2xl" role="status">
            <span className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-[#e8f5ee] text-3xl font-bold text-[#1f7a45]" aria-hidden>✓</span>
            <p className="mt-4 text-xs font-bold uppercase tracking-[0.14em] text-[#1f8a4d]">Sign-up successful</p>
            <h2 className="rx-display mt-1 text-2xl font-extrabold">Email confirmed</h2>
            <p className="mt-2 text-[15px] leading-6 text-[var(--muted)]">Your account is ready. Next, choose instructor or admin to finish setting up.</p>
            <button onClick={() => navigate("/onboarding", { replace: true })} className="rx-primary mt-5">Continue setup</button>
          </div>
          ) : (
          <div className="rx-swap w-full max-w-sm rounded-[28px] bg-white p-7 text-center shadow-2xl">
            <span className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-[#eaf2fd] text-[var(--blue)]"><PaperPlaneTilt size={32} weight="duotone" /></span>
            <p className="mt-4 text-xs font-bold uppercase tracking-[0.14em] text-[#1f8a4d]">Account created — one step left</p>
            <h2 className="rx-display mt-1 text-2xl font-extrabold">Confirm your Gmail</h2>
            <p className="mt-2 text-[15px] leading-6 text-[var(--muted)]">We sent a link to <strong className="text-[var(--ink)]">{maskEmail(pendingEmail)}</strong>. Click it (on your phone or here). You can't sign in until you do.</p>
            <p className="mt-3 flex items-center justify-center gap-2 text-[13px] font-semibold text-[var(--blue)]">
              <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-[var(--blue)]" aria-hidden /> Waiting for you to click the link…
            </p>
            <p className="mt-2 rounded-xl bg-[#f6f3ee] px-3 py-2 text-[12.5px] leading-5 text-[var(--muted)]">Keep this page open.{TURNSTILE_SITE_KEY ? "" : ' It changes to "Sign-up successful" by itself.'} If your phone says "site can't be reached" after clicking, that's okay — the confirmation still worked. Not in your inbox? Check Spam.</p>
            {TURNSTILE_SITE_KEY && <p className="mt-2 text-[12.5px] font-semibold text-[var(--ink)]">After you click the link, come back here and tap the button below.</p>}
            {TURNSTILE_SITE_KEY && <Turnstile siteKey={TURNSTILE_SITE_KEY} onToken={setVerifyCaptcha} resetKey={verifyCaptchaKey} />}
            {info && <p className="mt-3 text-sm font-semibold text-[#1f8a4d]">{info}</p>}
            {error && <p className="mt-3 text-sm font-semibold text-[#c0412b]">{error}</p>}
            <button onClick={() => void checkConfirmed(true)} disabled={checkingConfirm} className="rx-primary mt-5">
              {checkingConfirm ? "Checking…" : "I clicked the link — continue"}
            </button>
            <button onClick={handleResendVerificationEmail} disabled={cooldown > 0} className="mt-3 w-full rounded-full border-[1.5px] border-[var(--line)] bg-white py-3 text-sm font-bold text-[var(--ink)] hover:border-[#d6cfc3] disabled:opacity-60">
              {cooldown > 0 ? `Send the email again in ${cooldown}s` : "Send the email again"}
            </button>
            <button onClick={backToForm} className="mt-3 inline-flex items-center gap-1.5 text-sm font-bold text-[var(--muted)] hover:text-[var(--ink)]"><ArrowLeft size={16} weight="bold" /> Back to sign in</button>
          </div>
          )}
        </div>
      )}

      {/* Left: the same campus and students as the home page. */}
      <section
        className="rx-stage hidden flex-col lg:sticky lg:top-0 lg:flex lg:h-screen"
        onPointerMove={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          const x = (e.clientX - box.left) / box.width - 0.5;
          const y = (e.clientY - box.top) / box.height - 0.5;
          e.currentTarget.style.setProperty("--px", `${(x * 18).toFixed(1)}px`);
          e.currentTarget.style.setProperty("--py", `${(y * 10).toFixed(1)}px`);
        }}
      >
        <div className="rx-stage-bg" style={{ backgroundImage: `url(${CAMPUS_URL})` }} />
        <div className="flex items-center justify-between px-10 pt-8">
          <TransitionLink to="/" className="flex items-center gap-3" aria-label="Back to the home page">
            <img src={SEAL_URL} alt="Ramon Magsaysay Memorial Colleges seal" className="h-11 w-11 rounded-full bg-white object-cover shadow" style={vt("rx-seal")} />
            <span>
              <strong className="rx-display block text-[15px] font-bold leading-tight">Ramon Magsaysay</strong>
              <span className="block text-xs text-[var(--muted)]">Memorial Colleges, Marbel</span>
            </span>
          </TransitionLink>
          <TransitionLink to="/" className="inline-flex items-center gap-1.5 rounded-full bg-white/80 px-3.5 py-2 text-xs font-bold text-[var(--ink)] shadow-sm backdrop-blur hover:bg-white">
            <ArrowLeft size={14} weight="bold" /> Home
          </TransitionLink>
        </div>
        <div className="rx-people">
          <img src={PEOPLE_URL} alt="RMMC-MI students" />
        </div>
      </section>

      {/* Right: the form. */}
      <section className="flex min-h-screen flex-col px-5 py-7 sm:px-10 lg:justify-center lg:py-12">
        <div className="mx-auto w-full max-w-[440px]">
          <div className="mb-8 flex items-center justify-between lg:hidden">
            <TransitionLink to="/" className="flex items-center gap-3">
              <img src={SEAL_URL} alt="Ramon Magsaysay Memorial Colleges seal" className="h-10 w-10 rounded-full bg-white object-cover shadow" style={vt("rx-seal")} />
              <strong className="rx-display text-[15px] font-bold leading-tight">RMMC-MI</strong>
            </TransitionLink>
            <TransitionLink to="/" className="inline-flex items-center gap-1 text-xs font-bold text-[var(--muted)]"><ArrowLeft size={14} weight="bold" /> Home</TransitionLink>
          </div>

          <div className={enter} style={{ "--d": ".05s" } as React.CSSProperties}>
            <div className="rx-switch" data-pip="switch" data-mode={mode} role="tablist" aria-label="Sign in or create an account">
              <span className="rx-switch-pill" aria-hidden />
              <button role="tab" aria-selected={isLogin} onClick={() => switchMode("login")}><SignIn size={18} weight={isLogin ? "fill" : "duotone"} /> Sign in</button>
              <button role="tab" aria-selected={!isLogin} onClick={() => switchMode("signup")}><UserCirclePlus size={18} weight={!isLogin ? "fill" : "duotone"} /> Create account</button>
            </div>
          </div>

          <div className="rx-formcard">
          <div key={mode} className={`${fromHome && !switched ? "rx-in" : swap} mt-9`} style={fromHome && !switched ? ({ "--d": ".3s" } as React.CSSProperties) : undefined}>
            <h1 className="rx-display text-[44px] font-extrabold leading-[0.95] sm:text-[52px]">{isLogin ? "Tap in." : "Make your ID."}</h1>
            <p className="mt-3 text-[16px] leading-7 text-[var(--muted)]">
              {isLogin ? "Sign in to take attendance and see your classes." : "It takes a minute. After this you choose instructor or admin, and your admin links you to your classes."}
            </p>
          </div>

          <div className="rx-in mt-8" style={{ "--d": fromHome ? ".38s" : ".15s" } as React.CSSProperties}>
            {GOOGLE_CLIENT_ID ? (
              <div className="relative flex min-h-[44px] justify-center" data-pip="google">
                {googleLoading && <p className="absolute inset-0 z-10 grid place-items-center rounded-full bg-white/90 text-sm font-bold">Signing you in…</p>}
                {!gisReady && <div className="h-11 w-full max-w-[400px] animate-pulse rounded-full bg-white ring-1 ring-[var(--line)]" aria-label="Loading Google sign-in" />}
                <div ref={gisButtonRef} className={`w-full max-w-[400px] ${gisReady ? "" : "hidden"}`} />
              </div>
            ) : (
              <button type="button" data-pip="google" onClick={handleGoogle} disabled={googleLoading || loading} className="flex h-12 w-full items-center justify-center gap-2.5 rounded-full border-[1.5px] border-[var(--line)] bg-white text-[15px] font-bold hover:border-[#d6cfc3]">
                <GoogleLogo size={20} weight="bold" /> {googleLoading ? "Signing you in…" : "Continue with Google"}
              </button>
            )}

            <div className="my-6 flex items-center gap-3 text-[13px] text-[#a29c92]">
              <span className="h-px flex-1 bg-[var(--line)]" />
              {isLogin ? "or with your username" : "or with your email"}
              <span className="h-px flex-1 bg-[var(--line)]" />
            </div>

            <form
              key={mode}
              onSubmit={submitPassword}
              onFocus={(e) => setFocused((e.target as unknown as HTMLInputElement).name || "")}
              onBlur={() => {
                // Wait a moment: moving from one box to the next shouldn't send Pip home and back.
                window.setTimeout(() => {
                  const a = document.activeElement as HTMLInputElement | null;
                  if (!a || a.tagName !== "INPUT" || !a.form) setFocused("");
                }, 250);
              }}
              className={`${swap} space-y-4`}
              noValidate
            >
              {!isLogin && (
                <>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <label className="block">
                      <span className="rx-label">First name</span>
                      <span className="rx-field"><input required name="firstName" value={firstName} onChange={(e) => setFirstName(e.target.value)} placeholder="Juan" autoComplete="given-name" /></span>
                    </label>
                    <label className="block">
                      <span className="rx-label">Last name</span>
                      <span className="rx-field"><input required name="lastName" value={lastName} onChange={(e) => setLastName(e.target.value)} placeholder="Dela Cruz" autoComplete="family-name" /></span>
                    </label>
                  </div>
                  <label className="block">
                    <span className="rx-label">Username <span className="font-normal text-[var(--muted)]">(you can sign in with this instead of your Gmail)</span></span>
                    <span className="rx-field"><IdentificationBadge size={22} weight="duotone" className="rx-ico" /><input required name="username" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="juan.delacruz" autoComplete="username" /></span>
                    {usernameHint && !usernameHint.ok && <span className="mt-1.5 block text-xs font-semibold text-[#c0412b]">{usernameHint.error}</span>}
                    {suggestions.length > 0 && (
                      <span className="mt-2.5 flex flex-wrap gap-1.5">
                        {suggestions.map((item) => (
                          <button key={item} type="button" onClick={() => setUsername(item)} className="rx-chipbtn" data-taken={suggAvail[item] === false} disabled={suggAvail[item] === false} title={suggAvail[item] === false ? "Taken" : "Use this"}>
                            {item}
                          </button>
                        ))}
                      </span>
                    )}
                  </label>
                </>
              )}

              {isLogin ? (
                <label className="block">
                  <span className="rx-label">Username or Gmail</span>
                  <span className="rx-field">
                    {identifier.includes("@") ? <EnvelopeSimple size={22} weight="duotone" className="rx-ico" /> : <IdentificationBadge size={22} weight="duotone" className="rx-ico" />}
                    <input required name="identifier" value={identifier} onChange={(e) => { setIdentifier(e.target.value); if (cardStatus === "denied") setCardStatus("idle"); }} placeholder="juan.delacruz" autoComplete="username" />
                  </span>
                </label>
              ) : (
                <label className="block">
                  <span className="rx-label">Email</span>
                  <span className="rx-field"><EnvelopeSimple size={22} weight="duotone" className="rx-ico" /><input required name="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="juan@gmail.com" autoComplete="email" /></span>
                  {email.trim() && !isValidEmailFormat(email.trim()) && <span className="mt-1.5 block text-xs font-semibold text-[#c0412b]">That doesn't look like an email yet.</span>}
                </label>
              )}

              <label className="block">
                <span className="flex items-center justify-between">
                  <span className="rx-label">Password</span>
                  {isLogin && <button type="button" onClick={handleForgotPassword} disabled={sendingReset} className="mb-1.5 text-[13px] font-bold text-[var(--blue)] hover:underline disabled:opacity-60">{sendingReset ? "Sending…" : "Forgot it?"}</button>}
                </span>
                <span className="rx-field">
                  <LockKey size={22} weight="duotone" className="rx-ico" />
                  <input required minLength={8} name="password" type={showPassword ? "text" : "password"} value={password} onChange={(e) => { setPassword(e.target.value); if (cardStatus === "denied") setCardStatus("idle"); }} placeholder={isLogin ? "Your password" : "At least 8 characters"} autoComplete={isLogin ? "current-password" : "new-password"} />
                  <button type="button" name="password" onClick={() => setShowPassword(!showPassword)} className="grid h-9 w-9 place-items-center rounded-full text-[#a29c92] hover:bg-[#f3efe8] hover:text-[var(--ink)]" aria-label={showPassword ? "Hide password" : "Show password"}>
                    {showPassword ? <EyeSlash size={20} weight="duotone" /> : <Eye size={20} weight="duotone" />}
                  </button>
                </span>
                {!isLogin && password.length > 0 && (
                  <span className="mt-2 flex items-center gap-2" aria-hidden>
                    {[8, 12, 16].map((n) => (
                      <span key={n} className="h-1.5 flex-1 rounded-full transition-colors duration-300" style={{ background: password.length >= n ? (n === 8 ? "var(--gold)" : n === 12 ? "var(--blue)" : "#1f8a4d") : "#ece6dc" }} />
                    ))}
                    <span className="w-16 text-right text-xs font-semibold text-[var(--muted)]">{password.length < 8 ? "Too short" : password.length < 12 ? "OK" : password.length < 16 ? "Good" : "Strong"}</span>
                  </span>
                )}
              </label>

              {!isLogin && (
                <label className="block">
                  <span className="rx-label">Repeat password</span>
                  <span className="rx-field"><LockKey size={22} weight="duotone" className="rx-ico" /><input required minLength={8} name="confirm" type={showPassword ? "text" : "password"} value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} placeholder="Type it again" autoComplete="new-password" /></span>
                  {confirmPassword && confirmPassword !== password && <span className="mt-1.5 block text-xs font-semibold text-[#c0412b]">Passwords don't match yet.</span>}
                </label>
              )}

              {TURNSTILE_SITE_KEY && <Turnstile siteKey={TURNSTILE_SITE_KEY} onToken={setCaptchaToken} resetKey={captchaResetKey} />}

              {error && (
                <div role="alert" className="rounded-2xl bg-[#fbeeea] px-4 py-3 text-[14px] text-[#9a3a28]">
                  <p className="font-semibold">{error}</p>
                  {isLogin && googleOnlyHint && (
                    <p className="mt-1 text-[13px] leading-5">
                      Made your account with Google? It has no password. Use the Google button above, or add a password later in Profile.
                    </p>
                  )}
                </div>
              )}
              {info && <p role="status" className="rounded-2xl bg-[#e8f5ee] px-4 py-3 text-[14px] font-semibold text-[#1f7a45]">{info}</p>}
              {emailExists && (
                <button type="button" onClick={() => { const keep = email; switchMode("login", () => { setIdentifier(keep); setEmail(""); }); }} className="w-full text-sm font-bold text-[var(--blue)] hover:underline">
                  Sign in with this email instead
                </button>
              )}

              <button type="submit" data-pip="submit" className="rx-primary" disabled={loading || cardStatus === "present"}>
                <span className="rx-run" aria-hidden><ArrowRight size={20} weight="bold" /></span>
                <span className="rx-run-label">
                  {cardStatus === "present" ? "You're in" : loading ? (isLogin ? "Checking…" : "Creating your account…") : isLogin ? "Sign in" : "Create account"}
                </span>
              </button>
            </form>

            <p className="mt-7 text-center text-[15px] text-[var(--muted)]">
              {isLogin ? "New here?" : "Already have an account?"}{" "}
              <button onClick={() => switchMode(isLogin ? "signup" : "login")} className="font-bold text-[var(--ink)] underline decoration-[var(--gold)] decoration-[3px] underline-offset-4 hover:text-[var(--blue)]">
                {isLogin ? "Create an account" : "Sign in"}
              </button>
            </p>
          </div>
          </div>
        </div>
      </section>

      {authStep === "form" && pipReady && (
        <Suspense fallback={null}>
          <PipCompanion mood={pipMood} message={pipMessage} focused={focused} status={pipStatus} mode={mode} onPoke={pokePip} />
        </Suspense>
      )}
    </main>
  );
}
