import { useEffect, useMemo, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { GraduationCap, ShieldCheck, UserRound, LogOut } from "lucide-react";
import { toast } from "sonner";
import AuthLoadingScreen from "@/components/AuthLoadingScreen";
import { AdminPendingPanel } from "@/components/AdminPendingPanel";
import { dashboardPathFor, isProfileComplete, useAuth, type AccountType } from "@/lib/auth";
import { validateUsername } from "@shared/api";
import { cn } from "@/lib/utils";

function splitFullName(full: string | null | undefined): { first: string; last: string } {
  const parts = (full ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { first: "", last: "" };
  if (parts.length === 1) return { first: parts[0], last: "" };
  return { first: parts[0], last: parts.slice(1).join(" ") };
}

export default function Onboarding() {
  const { user, profile, isAdmin, initializing, profileError, completeOnboarding, signOut, isUsernameTaken } = useAuth();
  const navigate = useNavigate();
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [username, setUsername] = useState("");
  const [usernameTouched, setUsernameTouched] = useState(false);
  const [usernameTakenHint, setUsernameTakenHint] = useState("");
  const [accountType, setAccountType] = useState<AccountType | "">("");
  const [departmentName, setDepartmentName] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [finishStage, setFinishStage] = useState(0);
  const [prefilled, setPrefilled] = useState(false);

  const completed = useMemo(() => isProfileComplete(profile), [profile]);

  useEffect(() => {
    if (prefilled || initializing || !user) return;
    const pf = profile?.first_name?.trim() ?? "";
    const pl = profile?.last_name?.trim() ?? "";
    if (pf || pl) {
      setFirstName(pf);
      setLastName(pl);
    } else {
      const split = splitFullName(profile?.full_name);
      if (split.first) setFirstName(split.first);
      if (split.last) setLastName(split.last);
      if (!split.first && !split.last) {
        const meta = user.user_metadata ?? {};
        const metaFull = (meta.full_name as string | undefined) ?? (meta.name as string | undefined) ?? "";
        const metaSplit = splitFullName(metaFull);
        if (metaSplit.first) setFirstName(metaSplit.first);
        if (metaSplit.last) setLastName(metaSplit.last);
      }
    }
    const pu = (profile?.username ?? "").trim();
    if (pu) setUsername(pu);
    else {
      const metaUsername = typeof user.user_metadata?.username === "string" ? (user.user_metadata.username as string).trim() : "";
      if (metaUsername) setUsername(metaUsername);
    }
    const metaRole = typeof user.user_metadata?.role === "string" ? (user.user_metadata.role as string).toLowerCase() : "";
    // Never preselect Admin from self-asserted signup metadata: admin access
    // requires the trusted claim and cannot be granted from this page.
    if (!profile?.role && metaRole === "instructor") setAccountType(metaRole as AccountType);
    else if (profile?.role === "admin" || profile?.role === "instructor") setAccountType(profile.role);
    setPrefilled(true);
  }, [prefilled, initializing, user, profile]);

  // Live username-taken hint (debounced) without silently changing anything.
  useEffect(() => {
    if (!usernameTouched || !username.trim()) {
      setUsernameTakenHint("");
      return;
    }
    const validity = validateUsername(username);
    if (!validity.ok) {
      setUsernameTakenHint("");
      return;
    }
    const id = window.setTimeout(async () => {
      const taken = await isUsernameTaken(username.trim(), user?.id);
      setUsernameTakenHint(taken ? "Username already exists. Please choose another username." : "");
    }, 450);
    return () => window.clearTimeout(id);
  }, [username, usernameTouched, isUsernameTaken, user?.id]);

  useEffect(() => {
    if (!finishing) return;
    const timers: number[] = [];
    timers.push(window.setTimeout(() => setFinishStage(1), 900));
    timers.push(window.setTimeout(() => setFinishStage(2), 1800));
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [finishing]);

  if (initializing) return <AuthLoadingScreen stage={1} />;

  if (!user) return <Navigate to="/login" replace />;

  if (!profile || profileError) {
    return (
      <div className="grid min-h-screen place-items-center bg-[#faf8f4] p-5">
        <div className="w-full max-w-sm rounded-2xl border border-[#ebe7e1] bg-white p-6 text-center shadow-xl">
          <h2 className="font-display text-lg font-bold">Your profile could not be loaded</h2>
          <p className="mt-2 text-sm text-[#77736d]">{profileError || "Your profile could not be loaded."}</p>
          <button
            onClick={async () => {
              await signOut();
              navigate("/login", { replace: true });
            }}
            className="mt-5 w-full rounded-xl bg-[#3f51c5] py-3 text-sm font-bold text-white transition hover:bg-[#303fae]"
          >
            Back to login
          </button>
        </div>
      </div>
    );
  }

  if (completed && !finishing) {
    // A completed profile carrying role "admin" without the trusted claim
    // (e.g. granted before admin claims existed) must NOT bounce to /admin:
    // the guard would send it straight back here. Show a pending notice.
    if (profile.role === "admin" && !isAdmin) {
      return (
        <AdminPendingPanel
          userId={user.id}
          onSignOut={async () => {
            await signOut();
            navigate("/login", { replace: true });
          }}
        />
      );
    }
    return <Navigate to={dashboardPathFor(profile.role)} replace />;
  }

  if (finishing) {
    return <AuthLoadingScreen stage={finishStage} />;
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving || finishing) return;
    setError("");
    if (accountType !== "admin" && accountType !== "instructor") {
      setError("Please select an account type.");
      return;
    }
    const { profile: next, error: saveError, code } = await completeOnboarding({
      firstName: firstName.trim(),
      lastName: lastName.trim(),
      username: username.trim(),
      accountType,
      departmentName,
    });
    if (saveError || !next) {
      if (code === "session") {
        await signOut();
        navigate("/login", { replace: true });
        return;
      }
      setError(saveError || "Unable to create your account. Please try again.");
      return;
    }
    toast.success("Account setup complete", { description: "Your workspace is ready." });
    setFinishing(true);
    setFinishStage(0);
    window.setTimeout(() => {
      navigate(dashboardPathFor(next.role), { replace: true });
    }, 2600);
  };

  const email = user.email ?? profile.email ?? "";

  return (
    <main className="flex min-h-screen items-start justify-center overflow-y-auto bg-[#faf8f4] px-5 pb-10 pt-10 sm:items-center">
      <div className="animate-modal w-full max-w-lg overflow-hidden rounded-3xl border border-[#ebe7e1] bg-white shadow-2xl shadow-[#263887]/10">
        <div className="border-b border-[#f0ece7] px-6 py-5 sm:px-8">
          <div className="flex items-center gap-3">
            <img
              src="https://cdn.builder.io/api/v1/image/assets%2Fc31cf18df1f543eebfa0d17130f8be9b%2F2c2392d1e5eb4e87828a2c1080871f85?format=webp&width=800&height=1200"
              alt="Ramon Magsaysay Memorial Colleges seal"
              className="h-10 w-10 rounded-full object-cover"
            />
            <div>
              <p className="font-display text-sm font-extrabold text-[#20212b]">Welcome to RMMC-MI</p>
              <p className="text-xs text-[#8c877f]">Let&apos;s finish setting up your account.</p>
            </div>
          </div>
        </div>

        <form onSubmit={submit} className="space-y-5 px-6 py-6 sm:px-8">
          <div>
            <h1 className="font-display text-xl font-extrabold text-[#20212b]">Account setup</h1>
            <p className="mt-1 text-sm text-[#8c877f]">
              {email ? (
                <>Signed in as <span className="font-bold text-[#4c4a45]">{email}</span>.</>
              ) : (
                <>Tell us who you are and how you&apos;ll use the workspace.</>
              )}
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="text-xs font-bold text-[#4c4a45]">
              First name
              <input
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                placeholder="First name"
                autoComplete="given-name"
                className="mt-2 w-full rounded-lg border border-[#e5ded5] p-3 text-sm font-normal outline-none transition focus:border-[#3f51c5]"
              />
            </label>
            <label className="text-xs font-bold text-[#4c4a45]">
              Last name
              <input
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                placeholder="Last name"
                autoComplete="family-name"
                className="mt-2 w-full rounded-lg border border-[#e5ded5] p-3 text-sm font-normal outline-none transition focus:border-[#3f51c5]"
              />
            </label>
          </div>

          <label className="block text-xs font-bold text-[#4c4a45]">
            Username
            <input
              value={username}
              onChange={(e) => {
                setUsername(e.target.value);
                setUsernameTouched(true);
              }}
              placeholder="e.g. jessie.p"
              autoComplete="username"
              className="mt-2 w-full rounded-lg border border-[#e5ded5] p-3 text-sm font-normal outline-none transition focus:border-[#3f51c5]"
            />
          </label>
          {usernameTakenHint && <p className="text-xs font-bold text-rose-600">{usernameTakenHint}</p>}

          <fieldset>
            <legend className="text-xs font-bold text-[#4c4a45]">Account type</legend>
            <div className="mt-2 grid gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setAccountType("instructor")}
                aria-pressed={accountType === "instructor"}
                className={cn(
                  "flex items-start gap-3 rounded-xl border p-4 text-left transition",
                  accountType === "instructor"
                    ? "border-[#3f51c5] bg-indigo-50/60 shadow-sm"
                    : "border-[#e5ded5] hover:border-[#3f51c5]",
                )}
              >
                <span className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-lg", accountType === "instructor" ? "bg-[#3f51c5] text-white" : "bg-indigo-50 text-[#3f51c5]")}>
                  <GraduationCap size={18} />
                </span>
                <span>
                  <span className="block text-sm font-bold text-[#20212b]">Instructor</span>
                  <span className="mt-0.5 block text-xs leading-5 text-[#8c877f]">Record and manage class attendance.</span>
                </span>
              </button>
              <button
                type="button"
                onClick={() => setAccountType("admin")}
                aria-pressed={accountType === "admin"}
                className={cn(
                  "flex items-start gap-3 rounded-xl border p-4 text-left transition",
                  accountType === "admin" ? "border-[#3f51c5] bg-indigo-50/60 shadow-sm" : "border-[#e5ded5] hover:border-[#3f51c5]",
                )}
              >
                <span className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-lg", accountType === "admin" ? "bg-[#3f51c5] text-white" : "bg-indigo-50 text-[#3f51c5]")}>
                  <ShieldCheck size={18} />
                </span>
                <span>
                  <span className="block text-sm font-bold text-[#20212b]">Admin</span>
                  <span className="mt-0.5 block text-xs leading-5 text-[#8c877f]">Manage a department. Needs approval.</span>
                </span>
              </button>
            </div>
          </fieldset>

          {accountType === "admin" && (
            <label className="block text-xs font-bold text-[#4c4a45]">
              Department you will manage
              <input
                value={departmentName}
                onChange={(e) => setDepartmentName(e.target.value)}
                maxLength={80}
                placeholder="e.g. BS Criminology"
                className="mt-2 w-full rounded-lg border border-[#e5ded5] p-3 text-sm font-normal outline-none transition focus:border-[#3f51c5]"
              />
              <span className="mt-1 block text-[11px] font-normal text-[#8c877f]">The administrator reviews your request before you get access.</span>
            </label>
          )}

          {error && <p className="text-xs font-bold text-rose-600">{error}</p>}

          <button
            type="submit"
            disabled={saving}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#3f51c5] py-3.5 text-sm font-bold text-white shadow-lg shadow-indigo-200 transition hover:bg-[#303fae] disabled:opacity-70"
          >
            <UserRound size={16} /> {saving ? "Saving your account..." : "Complete setup"}
          </button>

          <button
            type="button"
            onClick={async () => {
              await signOut();
              navigate("/login", { replace: true });
            }}
            className="mx-auto flex items-center gap-1.5 text-xs font-bold text-[#8c877f] transition hover:text-[#3f51c5]"
          >
            <LogOut size={13} /> Sign out
          </button>
        </form>
      </div>
    </main>
  );
}
