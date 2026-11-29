import { useMemo, useState } from "react";
import { Download, Search } from "@/components/icons";
import { Avatar } from "@/components/profile/ProfileView";
import { EmptyState } from "@/components/academy/ui";
import { downloadCsv, toCsv } from "@/lib/attendance-overview";
import { displayName, roleLabel, type Person } from "@/lib/people";

export type AuditEntry = { id: string; userId: string | null; action: string; description: string | null; createdAt: string | null };

/** Plain words for every action the app writes to audit_logs. */
export const ACTION_TEXT: Record<string, { text: string; area: Area }> = {
  "class.create": { text: "Created a class", area: "classes" },
  "class.import": { text: "Imported a class list", area: "classes" },
  "class.delete": { text: "Deleted a class", area: "classes" },
  "class.assign": { text: "Assigned an instructor", area: "classes" },
  "class.unassign": { text: "Removed an instructor", area: "classes" },
  "class.code": { text: "Made a class code", area: "classes" },
  "class.connect": { text: "Added a class with a code", area: "classes" },
  "attendance.submit": { text: "Submitted attendance", area: "attendance" },
  "attendance.cancel": { text: "Marked a class as not held", area: "attendance" },
};

type Area = "classes" | "attendance" | "other";
const AREA_TEXT: Record<Area, string> = { classes: "Classes", attendance: "Attendance", other: "Other" };
const AREA_TONE: Record<Area, string> = { classes: "#3f51c5", attendance: "#2f7d4f", other: "#77736d" };

export function describeAction(action: string): { text: string; area: Area } {
  if (ACTION_TEXT[action]) return ACTION_TEXT[action];
  const [head, tail] = action.split(".");
  const words = (tail || head || action).replace(/[_-]/g, " ");
  return { text: words.charAt(0).toUpperCase() + words.slice(1), area: "other" };
}

function dayLabel(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return "Today";
  if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
  return d.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric", year: "numeric" });
}

export default function AuditLog({ entries, peopleById, limit, onArchive }: { entries: AuditEntry[]; peopleById: Map<string, Person>; limit: number; onArchive?: (days: number) => Promise<void> }) {
  const [when, setWhen] = useState<"all" | "today" | "week" | "month">("all");
  const [show, setShow] = useState(40);
  const [archiving, setArchiving] = useState(false);
  const [query, setQuery] = useState("");
  const [area, setArea] = useState<"all" | Area>("all");
  const [who, setWho] = useState("all");

  const rows = useMemo(
    () =>
      entries.map((e) => {
        const person = e.userId ? peopleById.get(e.userId) ?? null : null;
        const meta = describeAction(e.action);
        return {
          ...e,
          person,
          name: person ? displayName(person) : e.userId ? "Former user" : "System",
          role: person ? roleLabel(person.role) : "",
          ...meta,
        };
      }),
    [entries, peopleById],
  );

  const actors = useMemo(() => Array.from(new Map(rows.filter((r) => r.userId).map((r) => [r.userId as string, r.name])).entries()).sort((a, b) => a[1].localeCompare(b[1])), [rows]);

  const since = when === "all" ? 0 : Date.now() - (when === "today" ? 1 : when === "week" ? 7 : 30) * 86_400_000;
  const shown = rows.filter((r) => {
    if (since && (!r.createdAt || new Date(r.createdAt).getTime() < since)) return false;
    if (area !== "all" && r.area !== area) return false;
    if (who !== "all" && r.userId !== who) return false;
    const q = query.trim().toLowerCase();
    return !q || [r.name, r.text, r.description ?? "", r.action].join(" ").toLowerCase().includes(q);
  });

  const groups = useMemo(() => {
    const map = new Map<string, typeof shown>();
    for (const r of shown.slice(0, show)) {
      const key = r.createdAt ? new Date(r.createdAt).toDateString() : "Unknown date";
      map.set(key, [...(map.get(key) ?? []), r]);
    }
    return Array.from(map.entries());
  }, [shown, show]);

  const exportCsv = () =>
    downloadCsv(
      `audit-log-${new Date().toISOString().slice(0, 10)}.csv`,
      toCsv(["Date and time", "Person", "Role", "Action", "Details"], shown.map((r) => [r.createdAt ? new Date(r.createdAt).toLocaleString() : "", r.name, r.role, r.text, r.description ?? ""])),
    );

  const select = "h-10 rounded-xl border border-[#e4e0d9] bg-white px-3 text-xs font-semibold text-[#1b1f3b] outline-none";

  return (
    <main className="px-4 py-6 sm:px-8 sm:py-8">
      <div className="mx-auto max-w-4xl">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <h1 className="font-display text-[26px] font-extrabold leading-tight tracking-tight text-[#1b1f3b] sm:text-[30px]">Audit log</h1>
            <p className="mt-1 max-w-xl text-sm text-[#77736d]">
              Who changed classes and attendance, and when. {entries.length >= limit ? `Showing the latest ${limit} actions.` : `${entries.length} actions so far.`}
            </p>
          </div>
          <button onClick={exportCsv} disabled={shown.length === 0} className="inline-flex h-10 items-center gap-2 rounded-xl border border-[#e4e0d9] bg-white px-4 text-xs font-bold text-[#1b1f3b] hover:border-[#c9c3b9] disabled:opacity-40">
            <Download size={15} /> Download CSV
          </button>
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-2">
          <label className="flex h-10 min-w-[200px] flex-1 items-center gap-2 rounded-xl border border-[#e4e0d9] bg-white px-3 text-[#a19c94] focus-within:border-[#3f51c5]">
            <Search size={15} />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search people, actions or details" className="w-full bg-transparent text-sm text-[#1b1f3b] outline-none placeholder:text-[#b3aea6]" />
          </label>
          <select value={area} onChange={(e) => setArea(e.target.value as "all" | Area)} aria-label="Type of action" className={select}>
            <option value="all">Every type</option>
            <option value="classes">Classes</option>
            <option value="attendance">Attendance</option>
            <option value="other">Other</option>
          </select>
          <div className="flex rounded-xl bg-[#f1efea] p-1 text-xs font-bold">
            {([["all", "All"], ["today", "Today"], ["week", "7 days"], ["month", "30 days"]] as const).map(([v, l]) => (
              <button key={v} onClick={() => { setWhen(v); setShow(40); }} className={`rounded-lg px-3 py-1.5 ${when === v ? "bg-white text-[#1b1f3b] shadow-sm" : "text-[#77736d]"}`}>{l}</button>
            ))}
          </div>
          {actors.length > 1 && (
            <select value={who} onChange={(e) => setWho(e.target.value)} aria-label="Person" className={select}>
              <option value="all">Everyone</option>
              {actors.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select>
          )}
        </div>

        <div className="mt-6">
          {entries.length === 0 ? (
            <EmptyState title="Nothing logged yet" body="Creating, importing, assigning and deleting classes, and submitting attendance, will show up here." />
          ) : shown.length === 0 ? (
            <EmptyState title="Nothing matches" body="Try a different search or filter." />
          ) : (
            <div className="space-y-6">
              {groups.map(([key, list]) => (
                <section key={key}>
                  <h2 className="mb-2 text-xs font-bold text-[#77736d]">{list[0].createdAt ? dayLabel(list[0].createdAt) : key}</h2>
                  <ol className="overflow-hidden rounded-2xl bg-white ring-1 ring-[#e8e4dd]">
                    {list.map((r) => (
                      <li key={r.id} className="flex gap-3 border-b border-[#f3f0ea] px-4 py-3 last:border-0 sm:px-5">
                        <Avatar person={r.person ?? { full_name: r.name, username: null, email: null, avatar_url: null }} size={34} />
                        <div className="min-w-0 flex-1">
                          <p className="text-sm text-[#1b1f3b]">
                            <strong>{r.name}</strong>
                            {r.role && <span className="text-[#a19c94]"> ({r.role.toLowerCase()})</span>}
                            <span className="text-[#4b4a46]"> {r.text.charAt(0).toLowerCase() + r.text.slice(1)}</span>
                          </p>
                          {r.description && <p className="mt-0.5 text-xs text-[#77736d]">{r.description}</p>}
                        </div>
                        <div className="shrink-0 text-right">
                          <span className="block text-[11px] tabular-nums text-[#8c877f]">{r.createdAt ? new Date(r.createdAt).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }) : ""}</span>
                          <span className="mt-1 inline-block text-[10px] font-bold" style={{ color: AREA_TONE[r.area] }}>{AREA_TEXT[r.area]}</span>
                        </div>
                      </li>
                    ))}
                  </ol>
                </section>
              ))}
              {shown.length > show && (
                <button onClick={() => setShow((n) => n + 40)} className="w-full rounded-xl border border-dashed border-[#d6d1c8] py-3 text-xs font-bold text-[#3f51c5] hover:bg-white">
                  Show {Math.min(40, shown.length - show)} more ({shown.length - show} left)
                </button>
              )}
            </div>
          )}
        </div>
        {onArchive && entries.length > 0 && (
          <div className="mt-8 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#e8e4dd] bg-[#faf9f6] p-4 text-xs text-[#57534e]">
            <span><b className="text-[#1b1f3b]">Too long?</b> Download the CSV, then archive entries older than 90 days. The last 90 days always stay.</span>
            <button
              disabled={archiving}
              onClick={async () => {
                if (!window.confirm("Download the CSV first. Remove audit entries older than 90 days now?")) return;
                setArchiving(true);
                try { await onArchive(90); } finally { setArchiving(false); }
              }}
              className="h-9 rounded-[10px] border border-[#e4d3cc] bg-white px-3 font-bold text-[#9a4532] hover:bg-[#fbf1ee] disabled:opacity-50"
            >
              {archiving ? "Archiving…" : "Archive older than 90 days"}
            </button>
          </div>
        )}
      </div>
    </main>
  );
}
