import { useMemo, useState } from "react";
import { Search } from "@/components/icons";
import { useDepartmentList } from "@/lib/departments";
import { departmentText, displayName, filterPeople, roleLabel, visiblePeople } from "@/lib/people";
import { openProfile, usePeople, useViewer } from "@/lib/usePeople";
import { ActivityText, Avatar, PresenceDot } from "./ProfileView";
import { activityLabel, useOnlineIds } from "@/lib/presence";

const FILTERS = [
  { key: "all", label: "Everyone" },
  { key: "admin", label: "Administrators" },
  { key: "instructor", label: "Instructors" },
  { key: "online", label: "Active now" },
] as const;

export default function PeoplePage() {
  const viewer = useViewer();
  const { data, isLoading, error, refetch } = usePeople();
  const departments = useDepartmentList();
  const [query, setQuery] = useState("");
  const [role, setRole] = useState<"all" | "admin" | "instructor" | "online">("all");
  const [limit, setLimit] = useState(24);
  const onlineIds = useOnlineIds();
  const nameOf = (id: string | null | undefined) => departments.find((d) => d.id === id)?.name ?? "";

  const people = useMemo(() => {
    const list = filterPeople(visiblePeople(viewer, data ?? []), query, role === "online" ? "all" : role);
    const filtered = role === "online" ? list.filter((p) => activityLabel(p.last_seen_at, onlineIds.has(p.id)).online) : list;
    return [...filtered].sort((a, b) => displayName(a).localeCompare(displayName(b)));
  }, [viewer, data, query, role, onlineIds]);

  return (
    <main className="animate-page p-4 sm:p-8">
      <div className="mx-auto max-w-5xl">
        <h1 className="font-display text-2xl font-bold text-[#20212b]">People</h1>
        <p className="mt-1 text-sm text-[#77736d]">
          {viewer.isTopAdmin ? "Everyone in the system." : "Administrators and colleagues in your department."} Click a card to open a profile.
        </p>

        <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center">
          <label className="relative block flex-1">
            <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#8c877f]" />
            <input
              value={query}
              onChange={(event) => { setQuery(event.target.value); setLimit(24); }}
              placeholder="Search by name or username"
              aria-label="Search people"
              className="w-full rounded-xl border border-[#e5ded5] bg-white py-2.5 pl-9 pr-3 text-sm outline-none focus:border-[#3f51c5]"
            />
          </label>
          <div className="flex gap-1.5">
            {FILTERS.map((f) => (
              <button
                key={f.key}
                onClick={() => setRole(f.key)}
                className={`rounded-full px-3.5 py-2 text-xs font-bold transition ${role === f.key ? "bg-[#3f51c5] text-white" : "bg-white text-[#5f5b55] ring-1 ring-[#e5ded5] hover:bg-[#faf8f4]"}`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {isLoading && <p className="py-16 text-center text-sm text-[#8c877f]">Loading people…</p>}
        {error && (
          <div className="mt-6 rounded-xl border border-[#ebe7e1] bg-white p-6 text-center">
            <p className="text-sm font-semibold">Couldn't load people.</p>
            <button onClick={() => void refetch()} className="mt-3 rounded-lg bg-[#3f51c5] px-4 py-2 text-xs font-bold text-white">Try again</button>
          </div>
        )}
        {!isLoading && !error && people.length === 0 && (
          <p className="py-16 text-center text-sm text-[#8c877f]">No one matches.</p>
        )}

        <ul className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {people.slice(0, limit).map((p) => (
            <li key={p.id}>
              <button
                type="button"
                onClick={() => openProfile(p.id)}
                className="group w-full overflow-hidden rounded-2xl border border-[#ebe7e1] bg-white text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md"
              >
                <div
                  className="h-16 bg-gradient-to-br from-[#0a1226] via-[#1b2f6e] to-[#4a68c9] bg-cover bg-center"
                  style={p.cover_url ? { backgroundImage: `url(${p.cover_url})` } : undefined}
                />
                <div className="-mt-7 px-4 pb-4">
                  <span className="relative inline-block">
                    <Avatar person={p} size={56} className="border-4 border-white shadow" />
                    <PresenceDot person={p} size={14} />
                  </span>
                  <p className="mt-2 truncate text-sm font-bold text-[#20212b] group-hover:text-[#3f51c5]">{displayName(p)}{p.id === viewer.id ? " (you)" : ""}</p>
                  <p className="truncate text-xs text-[#77736d]">{roleLabel(p.role)}, {departmentText(p, nameOf)}</p>
                  <ActivityText person={p} className="mt-1.5 text-[11px] font-semibold" />
                </div>
              </button>
            </li>
          ))}
        </ul>
        {people.length > 0 && (
          <div className="mt-5 flex items-center justify-between text-xs text-[#8c877f]">
            <span>Showing {Math.min(limit, people.length)} of {people.length}</span>
            {people.length > limit && (
              <button onClick={() => setLimit((n) => n + 24)} className="rounded-lg border border-[#e5ded5] bg-white px-4 py-2 font-bold text-[#3f51c5] hover:bg-[#faf8f4]">Show more</button>
            )}
          </div>
        )}
      </div>
    </main>
  );
}
