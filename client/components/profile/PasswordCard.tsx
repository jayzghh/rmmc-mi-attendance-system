import { useState } from "react";
import { toast } from "sonner";
import { Eye, EyeSlash, LockKey } from "@phosphor-icons/react";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/lib/supabase";

/**
 * Add or change a password. People who signed up with Google have none, so
 * typing their username + password on the sign-in page fails until they add one here.
 */
export default function PasswordCard() {
  const { user, profile } = useAuth();
  const [open, setOpen] = useState(false);
  const [pw, setPw] = useState("");
  const [again, setAgain] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const providers = (user?.app_metadata?.providers as string[] | undefined) ?? [];
  const googleOnly = providers.includes("google") && !providers.includes("email");
  const handle = profile?.username ? `@${profile.username}` : "your username";

  const save = async () => {
    if (pw.length < 8) return toast.error("Use at least 8 characters.");
    if (pw !== again) return toast.error("The two passwords don't match.");
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password: pw });
    setBusy(false);
    if (error) return toast.error(error.message || "Couldn't save the password.");
    toast.success(googleOnly ? "Password added" : "Password changed", { description: `You can now sign in with ${handle} or your Gmail and this password.` });
    setPw("");
    setAgain("");
    setOpen(false);
  };

  return (
    <section className="mt-5 rounded-2xl border border-[#ebe7e1] bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-[#eaf2fd] text-[#1f5fbf]"><LockKey size={22} weight="duotone" /></span>
          <div>
            <h2 className="text-sm font-bold text-[#20212b]">Password</h2>
            <p className="text-xs text-[#77736d]">
              {googleOnly ? `You sign in with Google. Add a password to also sign in with ${handle}.` : "Change the password you use with your username or Gmail."}
            </p>
          </div>
        </div>
        {!open && (
          <button onClick={() => setOpen(true)} className="rounded-[10px] bg-[#10213f] px-4 py-2 text-xs font-bold text-white">
            {googleOnly ? "Add a password" : "Change password"}
          </button>
        )}
      </div>
      {open && (
        <form className="mt-4 grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <label className="text-xs font-bold text-[#3d3a35]">
            New password
            <span className="mt-1.5 flex h-11 items-center gap-2 rounded-xl border border-[#e7e1d7] bg-white px-3 focus-within:border-[#1f5fbf]">
              <input type={show ? "text" : "password"} value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" className="min-w-0 flex-1 bg-transparent text-sm font-normal outline-none" placeholder="At least 8 characters" />
              <button type="button" onClick={() => setShow(!show)} aria-label={show ? "Hide password" : "Show password"} className="text-[#a29c92]">{show ? <EyeSlash size={18} /> : <Eye size={18} />}</button>
            </span>
          </label>
          <label className="text-xs font-bold text-[#3d3a35]">
            Repeat it
            <span className="mt-1.5 flex h-11 items-center rounded-xl border border-[#e7e1d7] bg-white px-3 focus-within:border-[#1f5fbf]">
              <input type={show ? "text" : "password"} value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" className="min-w-0 flex-1 bg-transparent text-sm font-normal outline-none" />
            </span>
          </label>
          <div className="flex gap-2">
            <button type="button" onClick={() => { setOpen(false); setPw(""); setAgain(""); }} className="h-11 rounded-xl px-3 text-xs font-bold text-[#77736d] hover:bg-[#f3efe8]">Cancel</button>
            <button type="submit" disabled={busy} className="h-11 rounded-xl bg-[#10213f] px-4 text-xs font-bold text-white disabled:opacity-50">{busy ? "Saving…" : "Save"}</button>
          </div>
        </form>
      )}
    </section>
  );
}
