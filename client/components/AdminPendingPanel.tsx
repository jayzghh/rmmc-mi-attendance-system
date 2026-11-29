import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { fetchMyLatestRequest, requestDepartmentHead, type AdminRequest } from "@/lib/adminRequests";

/**
 * Shown to a signed-in "admin" account that has no admin claim yet.
 * Explains where the department-head request stands and lets the user
 * (re)send it or pick up their access once the top admin approved it.
 */
export function AdminPendingPanel({ userId, onSignOut }: { userId: string; onSignOut: () => void }) {
  const [request, setRequest] = useState<AdminRequest | null>(null);
  const [loading, setLoading] = useState(true);
  const [department, setDepartment] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setRequest(await fetchMyLatestRequest(userId));
      setMessage("");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not load your request.");
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => { void load(); }, [load]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      await requestDepartmentHead(department);
      setDepartment("");
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not send your request.");
    } finally {
      setBusy(false);
    }
  };

  // Approved: the new claim only reaches the browser with a fresh token.
  const continueAsAdmin = async () => {
    setBusy(true);
    setMessage("");
    const { error } = await supabase.auth.refreshSession();
    if (error) {
      setBusy(false);
      setMessage("Please sign out and sign in again to open your workspace.");
      return;
    }
    window.location.assign("/admin");
  };

  const status = request?.status ?? null;

  return (
    <div className="grid min-h-screen place-items-center bg-[#faf8f4] p-5">
      <div className="w-full max-w-sm rounded-2xl border border-[#ebe7e1] bg-white p-6 text-center shadow-xl">
        {loading ? (
          <p className="text-sm text-[#77736d]">Checking your request…</p>
        ) : status === "pending" ? (
          <>
            <h2 className="font-display text-lg font-bold">Waiting for approval</h2>
            <p className="mt-2 text-sm text-[#77736d]">
              Your request to manage <strong>{request?.department_name}</strong> was sent. We'll email you at your Gmail as soon as the administrator decides. You can close this page.
            </p>
            <button onClick={() => void load()} className="mt-5 w-full rounded-xl border border-[#e5ded5] py-3 text-sm font-bold text-[#4c4a45] transition hover:border-[#3f51c5]">
              Check again
            </button>
          </>
        ) : status === "approved" ? (
          <>
            <h2 className="font-display text-lg font-bold">You are approved</h2>
            <p className="mt-2 text-sm text-[#77736d]">
              You can now manage <strong>{request?.department_name}</strong>.
            </p>
            <button disabled={busy} onClick={() => void continueAsAdmin()} className="mt-5 w-full rounded-xl bg-[#3f51c5] py-3 text-sm font-bold text-white transition hover:bg-[#303fae] disabled:opacity-70">
              {busy ? "Opening…" : "Open my workspace"}
            </button>
          </>
        ) : (
          <form onSubmit={submit}>
            <h2 className="font-display text-lg font-bold">
              {status === "rejected" ? "Request declined" : "Request admin access"}
            </h2>
            <p className="mt-2 text-sm text-[#77736d]">
              {status === "rejected"
                ? request?.decision_note || "The administrator declined your last request. You can send a new one."
                : "Tell us which department you will manage. The administrator must approve it first."}
            </p>
            <input
              value={department}
              onChange={(event) => setDepartment(event.target.value)}
              maxLength={80}
              placeholder="e.g. BS Criminology"
              aria-label="Department name"
              className="mt-4 w-full rounded-lg border border-[#e5ded5] p-3 text-sm outline-none transition focus:border-[#3f51c5]"
            />
            <button type="submit" disabled={busy || department.trim().length < 2} className="mt-3 w-full rounded-xl bg-[#3f51c5] py-3 text-sm font-bold text-white transition hover:bg-[#303fae] disabled:opacity-60">
              {busy ? "Sending…" : "Send request"}
            </button>
          </form>
        )}
        {message && <p className="mt-3 text-xs font-bold text-rose-600">{message}</p>}
        <button onClick={onSignOut} className="mt-4 text-xs font-bold text-[#8c877f] transition hover:text-[#3f51c5]">
          Sign out
        </button>
      </div>
    </div>
  );
}
