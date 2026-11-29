import { useState } from "react";
import { Eye, EyeSlash } from "@phosphor-icons/react";
import { checkNewPassword, type PasswordCheck } from "@/lib/password-recovery";

/**
 * New password + repeat, with a show/hide switch and the rules listed under
 * the fields (each one turns green as soon as it is met).
 */
export default function NewPasswordFields({
  password,
  again,
  onPassword,
  onAgain,
  username,
  disabled,
  autoFocus,
}: {
  password: string;
  again: string;
  onPassword: (v: string) => void;
  onAgain: (v: string) => void;
  username?: string | null;
  disabled?: boolean;
  autoFocus?: boolean;
}) {
  const [show, setShow] = useState(false);
  const checks: PasswordCheck[] = checkNewPassword(password, again, username);
  const field = "mt-1.5 flex h-11 items-center gap-2 rounded-xl border border-[#e4e0d9] bg-white px-3 focus-within:border-[#3f51c5] focus-within:ring-4 focus-within:ring-[#3f51c5]/10";
  return (
    <div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-[13px] font-semibold reg-ink-2">
          New password
          <span className={field}>
            <input
              type={show ? "text" : "password"}
              value={password}
              onChange={(e) => onPassword(e.target.value)}
              autoComplete="new-password"
              autoFocus={autoFocus}
              disabled={disabled}
              placeholder="At least 8 characters"
              className="bare-input min-w-0 flex-1 bg-transparent text-sm font-normal text-[#1b1f3b] outline-none placeholder:text-[#b3aea6]"
            />
            <button type="button" onClick={() => setShow((v) => !v)} aria-label={show ? "Hide passwords" : "Show passwords"} className="text-[#a19c94] hover:text-[#1b1f3b]">
              {show ? <EyeSlash size={18} /> : <Eye size={18} />}
            </button>
          </span>
        </label>
        <label className="block text-[13px] font-semibold reg-ink-2">
          Type it again
          <span className={field}>
            <input
              type={show ? "text" : "password"}
              value={again}
              onChange={(e) => onAgain(e.target.value)}
              autoComplete="new-password"
              disabled={disabled}
              className="bare-input min-w-0 flex-1 bg-transparent text-sm font-normal text-[#1b1f3b] outline-none"
            />
          </span>
        </label>
      </div>
      <ul className="mt-3 grid gap-x-5 gap-y-1 text-[13px] sm:grid-cols-2" aria-label="Password rules">
        {checks.map((c) => (
          <li key={c.id} className="flex items-center gap-2" style={{ color: c.ok ? "var(--reg-taken)" : "var(--reg-muted)" }}>
            <span aria-hidden className="grid h-4 w-4 shrink-0 place-items-center rounded-full text-[10px] font-black" style={c.ok ? { background: "var(--reg-taken)", color: "var(--reg-sheet)" } : { boxShadow: "inset 0 0 0 1.5px currentColor" }}>
              {c.ok ? "✓" : ""}
            </span>
            {c.label}
            {!c.required && <span className="reg-muted">(recommended)</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}
