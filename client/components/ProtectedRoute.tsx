import { Navigate } from "react-router-dom";
import AuthLoadingScreen from "@/components/AuthLoadingScreen";
import { dashboardPathFor, isProfileComplete, useAuth, type Role } from "@/lib/auth";

export default function ProtectedRoute({ allow, children }: { allow: Role | "any"; children: React.ReactNode }) {
  const { user, profile, role, isAdmin, initializing, profileError, signOut } = useAuth();

  if (initializing) {
    return <AuthLoadingScreen stage={1} />;
  }

  if (!user) return <Navigate to="/login" replace />;

  if (!profile || profileError) {
    return (
      <div className="grid min-h-screen place-items-center bg-[#faf8f4] p-5">
        <div className="w-full max-w-sm rounded-2xl border border-[#ebe7e1] bg-white p-6 text-center shadow-xl">
          <h2 className="font-display text-lg font-bold">We could not load your profile</h2>
          <p className="mt-2 text-sm text-[#77736d]">{profileError || "Your account is not linked to a profile yet. Please try signing in again."}</p>
          <button
            onClick={async () => {
              await signOut();
              window.location.href = "/login";
            }}
            className="mt-5 w-full rounded-xl bg-[#3f51c5] py-3 text-sm font-bold text-white transition hover:bg-[#303fae]"
          >
            Back to login
          </button>
        </div>
      </div>
    );
  }

  // New/incomplete accounts must NEVER enter a dashboard directly.
  // Send them to onboarding first. Existing completed accounts pass through.
  if (!isProfileComplete(profile)) return <Navigate to="/onboarding" replace />;

  // /admin requires the trusted app_metadata claim. profiles.role alone
  // never grants admin access, so users without the claim are sent to a
  // non-admin destination (instructors to their workspace, everyone else
  // back to onboarding, which handles the pending-admin case explicitly).
  if (allow === "admin" && !isAdmin) {
    return <Navigate to={role === "instructor" ? "/instructor" : "/onboarding"} replace />;
  }

  if (allow !== "any" && role !== allow) return <Navigate to={dashboardPathFor(role)} replace />;

  return <>{children}</>;
}
