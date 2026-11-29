import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Loader2, Search, X } from "@/components/icons";
import { displayName, findPersonByEmail, normalizeEmail, roleLabel, searchPeople, type Person } from "@/lib/people";
import { Avatar } from "./ProfileView";

type Status = "idle" | "typing" | "searching" | "suggest" | "found" | "not_found" | "wrong_role" | "self" | "error";

type Props = {
  /** The confirmed person, or null. */
  value: Person | null;
  onChange: (person: Person | null) => void;
  /** Only accept accounts with this role (e.g. "instructor" for class assignment). */
  requireRole?: "instructor" | "admin";
  /** The signed-in user: you can't pick yourself. */
  selfId?: string | null;
  label?: string;
  placeholder?: string;
  autoFocus?: boolean;
  disabled?: boolean;
  /** "plain" sits inside the iOS-style inbox; "card" is the admin look. */
  variant?: "card" | "plain";
};

/**
 * Type a name or a Gmail → matching accounts appear with photo, name and
 * role so you can pick the right person. A full email is matched exactly.
 * No dropdown of every user.
 */
export default function PersonEmailLookup({
  value,
  onChange,
  requireRole,
  selfId,
  label = "Name or email",
  placeholder = "Type a name or Gmail",
  autoFocus,
  disabled,
  variant = "card",
}: Props) {
  const [text, setText] = useState(value?.email ?? "");
  const [status, setStatus] = useState<Status>(value ? "found" : "idle");
  const [wrongPerson, setWrongPerson] = useState<Person | null>(null);
  const [error, setError] = useState("");
  const [matches, setMatches] = useState<Person[]>([]);
  const [active, setActive] = useState(0);
  const seq = useRef(0);
  // Text the user picked from the list: don't search it again.
  const pickedText = useRef<string | null>(null);

  useEffect(() => {
    if (!value) return;
    if (value.email && normalizeEmail(value.email) !== normalizeEmail(text)) setText(value.email);
    setStatus("found");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value?.id]);

  useEffect(() => {
    if (pickedText.current !== null && pickedText.current === text) return;
    pickedText.current = null;
    const email = normalizeEmail(text);
    const query = text.trim();
    if (value && ((email && normalizeEmail(value.email) === email) || query === displayName(value))) return;
    if (value) onChange(null);
    setMatches([]);
    if (!query) {
      setStatus("idle");
      return;
    }
    if (!email && query.length < 2) {
      setStatus("typing");
      return;
    }
    const mine = ++seq.current;
    setStatus("searching");
    const timer = window.setTimeout(async () => {
      try {
        if (email) {
          // A full email: match exactly one account.
          const result = await findPersonByEmail(email);
          if (mine !== seq.current) return;
          if (result.kind !== "found") {
            setStatus("not_found");
            return;
          }
          const person = result.person;
          if (selfId && person.id === selfId) {
            setWrongPerson(person);
            setStatus("self");
            return;
          }
          if (requireRole && person.role !== requireRole) {
            setWrongPerson(person);
            setStatus("wrong_role");
            return;
          }
          setStatus("found");
          onChange(person);
          return;
        }
        // A name or part of an email: show matching people to pick from.
        const found = (await searchPeople(query, { role: requireRole, limit: 8 })).filter((p) => p.id !== selfId);
        if (mine !== seq.current) return;
        setMatches(found);
        setActive(0);
        setStatus(found.length ? "suggest" : "not_found");
      } catch (err) {
        if (mine !== seq.current) return;
        setError(err instanceof Error ? err.message : "Couldn't look that up.");
        setStatus("error");
      }
    }, 300);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);

  const pick = (person: Person) => {
    seq.current++;
    const shown = person.email || displayName(person);
    pickedText.current = shown;
    setText(shown);
    setMatches([]);
    setStatus("found");
    onChange(person);
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (status !== "suggest" || matches.length === 0) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((i) => (i + 1) % matches.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((i) => (i - 1 + matches.length) % matches.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      pick(matches[active]);
    } else if (event.key === "Escape") {
      setMatches([]);
      setStatus("idle");
    }
  };

  const clear = () => {
    seq.current++;
    pickedText.current = null;
    setText("");
    setMatches([]);
    setStatus("idle");
    onChange(null);
  };

  const plain = variant === "plain";

  return (
    <div className={plain ? "w-full" : "w-full"}>
      {!plain && <span className="mb-1.5 block text-xs font-semibold text-[#4b4a46]">{label}</span>}
      <div
        className={
          plain
            ? "flex items-center gap-2"
            : "flex items-center gap-2 rounded-xl border border-[#e4e0d9] bg-white px-3 transition focus-within:border-[#3f51c5] focus-within:ring-4 focus-within:ring-[#3f51c5]/10"
        }
      >
        {!plain && <Search size={15} className="shrink-0 text-[#a19c94]" />}
        <input
          type="text"
          autoComplete="off"
          role="combobox"
          aria-expanded={status === "suggest"}
          aria-autocomplete="list"
          spellCheck={false}
          value={text}
          disabled={disabled}
          autoFocus={autoFocus}
          aria-label={label}
          placeholder={placeholder}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={onKeyDown}
          className={plain ? "min-w-0 flex-1 bg-transparent text-[15px] text-black outline-none" : "min-w-0 flex-1 bg-transparent py-2.5 text-sm text-[#1f2430] outline-none placeholder:text-[#b3aea6] disabled:opacity-50"}
        />
        {status === "searching" && <Loader2 size={15} className="shrink-0 animate-spin text-[#3f51c5]" />}
        {text && status !== "searching" && !disabled && (
          <button type="button" onClick={clear} className="grid h-6 w-6 shrink-0 place-items-center rounded-full text-[#a19c94] hover:bg-[#f2efe9]" aria-label="Clear">
            <X size={13} />
          </button>
        )}
      </div>

      <div aria-live="polite" className="mt-2 empty:hidden">
        {status === "suggest" && matches.length > 0 && (
          <ul role="listbox" className="max-h-64 overflow-y-auto rounded-xl border border-[#e4e0d9] bg-white p-1 shadow-[0_12px_30px_-12px_rgba(15,23,42,0.25)]">
            {matches.map((person, index) => (
              <li key={person.id} role="option" aria-selected={index === active}>
                <button
                  type="button"
                  onMouseEnter={() => setActive(index)}
                  onClick={() => pick(person)}
                  className={`flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition ${index === active ? "bg-[#eef0fb]" : "hover:bg-[#f7f5f1]"}`}
                >
                  <Avatar person={person} size={34} />
                  <span className="min-w-0 flex-1">
                    <strong className="block truncate text-[13px] text-[#1f2430]">{displayName(person)}</strong>
                    <span className="block truncate text-[11px] text-[#77736d]">{person.email} · {roleLabel(person.role)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {status === "found" && value && (
          <div className="flex items-center gap-3 rounded-xl border border-[#cfe5d7] bg-[#eef7f1] p-2.5 pr-3">
            <Avatar person={value} size={40} className="ring-2 ring-white" />
            <div className="min-w-0 flex-1">
              <strong className="block truncate text-sm text-[#1f2430]">{displayName(value)}</strong>
              <span className="block truncate text-[11px] text-[#5f6b62]">{value.email} · {roleLabel(value.role)}</span>
            </div>
            <CheckCircle2 size={20} weight="fill" className="shrink-0 text-[#2f7d4f]" />
          </div>
        )}
        {status === "typing" && <p className="text-[11px] text-[#8c877f]">Keep typing a name or Gmail…</p>}
        {status === "not_found" && (
          <p className="rounded-lg bg-[#faf7f2] px-3 py-2 text-[11px] text-[#77736d]">
            {requireRole === "instructor" ? "No instructor matches that. " : "No account matches that. "}Check the spelling, or ask them to sign up first.
          </p>
        )}
        {(status === "wrong_role" || status === "self") && wrongPerson && (
          <div className="flex items-center gap-3 rounded-xl border border-[#ecd9b4] bg-[#f8f1e3] p-2.5">
            <Avatar person={wrongPerson} size={36} />
            <p className="min-w-0 text-[11px] text-[#7a5410]">
              <strong className="block truncate text-xs">{displayName(wrongPerson)}</strong>
              {status === "self" ? "That's your own account." : `This account is ${roleLabel(wrongPerson.role).toLowerCase()}, not ${requireRole === "instructor" ? "an instructor" : "an administrator"}.`}
            </p>
          </div>
        )}
        {status === "error" && <p className="rounded-lg bg-red-50 px-3 py-2 text-[11px] font-semibold text-red-700">{error}</p>}
      </div>
    </div>
  );
}
