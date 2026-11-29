import { useEffect, useState } from "react";
import { activityLabel, useOnlineIds } from "@/lib/presence";
import { Building2, CalendarDays, Clock, Mail, Pencil, ShieldCheck, UserRound } from "@/components/icons";
import { useDepartmentList } from "@/lib/departments";
import {
  canSeeEmail,
  departmentText,
  displayName,
  initialsOf,
  roleLabel,
  type Person,
  type Viewer,
} from "@/lib/people";

function fmtDate(value?: string | null): string {
  if (!value) return "—";
  const stamp = Date.parse(value);
  return Number.isNaN(stamp) ? "—" : new Date(stamp).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

export function Avatar({ person, size = 40, className = "" }: { person: Pick<Person, "full_name" | "username" | "email" | "avatar_url">; size?: number; className?: string }) {
  const name = displayName(person);
  return (
    <span
      className={`grid shrink-0 place-items-center overflow-hidden rounded-full bg-indigo-50 font-bold text-[#3f51c5] ${className}`}
      style={{ width: size, height: size, fontSize: Math.max(11, size * 0.36) }}
      aria-label={name}
    >
      {person.avatar_url ? <img src={person.avatar_url} alt={name} className="h-full w-full object-cover" loading="lazy" /> : initialsOf(name)}
    </span>
  );
}

/** Green dot + "Active now", or "Active 12 min ago". Re-renders each minute. */
export function ActivityText({ person, className = "" }: { person: Pick<Person, "id" | "last_seen_at" | "account_status">; className?: string }) {
  const onlineIds = useOnlineIds();
  const [, tick] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => tick((n) => n + 1), 60_000);
    return () => window.clearInterval(t);
  }, []);
  if ((person.account_status || "active").toLowerCase() !== "active") {
    return <span className={`inline-flex items-center gap-1.5 text-[#9a4532] ${className}`}><span className="h-2 w-2 rounded-full bg-[#b4533c]" />Account turned off</span>;
  }
  const a = activityLabel(person.last_seen_at, onlineIds.has(person.id));
  return (
    <span className={`inline-flex items-center gap-1.5 ${a.online ? "text-[#2f7d4f]" : "text-[#8c877f]"} ${className}`}>
      <span className={`h-2 w-2 rounded-full ${a.online ? "bg-[#2fa864] shadow-[0_0_0_3px_rgba(47,168,100,.18)]" : "bg-[#cfc9c0]"}`} />
      {a.text}
    </span>
  );
}

/** Small presence dot to sit on the corner of an avatar. */
export function PresenceDot({ person, size = 12 }: { person: Pick<Person, "id" | "last_seen_at">; size?: number }) {
  const onlineIds = useOnlineIds();
  const a = activityLabel(person.last_seen_at, onlineIds.has(person.id));
  if (!a.online) return null;
  return <span aria-label="Active now" className="absolute bottom-0.5 right-0.5 rounded-full border-2 border-white bg-[#2fa864]" style={{ width: size, height: size }} />;
}

function InfoRow({ icon, label, value }: { icon: React.ReactNode; label: string; value: React.ReactNode }) {
  return (
    <li className="flex items-center gap-3 py-2.5">
      <span className="grid h-9 w-9 place-items-center rounded-full bg-[#f1f2fb] text-[#3f51c5]">{icon}</span>
      <span className="min-w-0">
        <span className="block break-words text-sm font-semibold text-[#20212b]">{value}</span>
        <span className="block text-[11px] text-[#8c877f]">{label}</span>
      </span>
    </li>
  );
}

type Props = {
  person: Person;
  viewer: Viewer;
  /** Edit button shows only for your own profile. */
  onEdit?: () => void;
  /** Compact layout for the popup. */
  compact?: boolean;
  extra?: React.ReactNode;
};

export default function ProfileView({ person, viewer, onEdit, compact = false, extra }: Props) {
  const departments = useDepartmentList();
  const nameOf = (id: string | null | undefined) => departments.find((d) => d.id === id)?.name ?? "";
  const isSelf = !!viewer.id && viewer.id === person.id;
  const name = displayName(person);
  const dept = departmentText(person, nameOf);
  const showEmail = canSeeEmail(viewer, person.id) && !!person.email;
  const active = (person.account_status || "active").toLowerCase() === "active";

  return (
    <article className="overflow-hidden rounded-2xl border border-[#ebe7e1] bg-white shadow-[0_8px_24px_rgba(15,23,42,0.06)]">
      <div
        className={`relative bg-gradient-to-br from-[#0a1226] via-[#1b2f6e] to-[#4a68c9] bg-cover bg-center ${compact ? "h-32 sm:h-40" : "h-44 sm:h-64"}`}
        style={person.cover_url ? { backgroundImage: `url(${person.cover_url})` } : undefined}
        data-testid="profile-cover"
      />
      <div className="px-5 pb-5 sm:px-8">
        <div className="relative z-10 -mt-12 flex flex-col gap-3 sm:-mt-16 sm:flex-row sm:items-end sm:justify-between">
          <span className="relative w-fit">
            <Avatar person={person} size={compact ? 96 : 128} className="border-4 border-white shadow-lg" />
            <PresenceDot person={person} size={compact ? 18 : 22} />
          </span>
          {isSelf && onEdit && (
            <button
              type="button"
              onClick={onEdit}
              className="inline-flex w-fit items-center gap-2 rounded-lg bg-[#3f51c5] px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-[#303fae]"
            >
              <Pencil size={14} /> Edit profile
            </button>
          )}
        </div>
        <h1 className="mt-3 font-display text-2xl font-bold text-[#20212b] sm:text-3xl" data-testid="profile-name">{name}</h1>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-3 py-1 text-xs font-bold text-[#3f51c5]">
            <ShieldCheck size={12} /> {roleLabel(person.role)}
          </span>
          <span className="inline-flex items-center gap-1 rounded-full bg-[#f4f1ec] px-3 py-1 text-xs font-semibold text-[#5f5b55]">
            <Building2 size={12} /> {dept}
          </span>
          <span className="rounded-full bg-[#f4f1ec] px-3 py-1 text-xs font-semibold"><ActivityText person={person} /></span>
        </div>
        {person.bio ? (
          <p className="mt-4 max-w-2xl whitespace-pre-line text-sm leading-6 text-[#4b5563]" data-testid="profile-bio">{person.bio}</p>
        ) : isSelf ? (
          <p className="mt-4 text-sm text-[#8c877f]">Add a short bio so people know who you are.</p>
        ) : null}

        <div className="mt-6 grid gap-4 md:grid-cols-2">
          <section className="rounded-2xl border border-[#ebe7e1] bg-[#faf8f4] px-4 py-2">
            <h2 className="pt-2 text-xs font-bold uppercase tracking-wide text-[#8c877f]">About</h2>
            <ul className="divide-y divide-[#eee9e2]">
              <InfoRow icon={<Building2 size={16} />} label="Department" value={dept} />
              <InfoRow icon={<UserRound size={16} />} label="Username" value={person.username ? `@${person.username}` : "—"} />
              {showEmail && <InfoRow icon={<Mail size={16} />} label="Email" value={person.email as string} />}
            </ul>
          </section>
          <section className="rounded-2xl border border-[#ebe7e1] bg-[#faf8f4] px-4 py-2">
            <h2 className="pt-2 text-xs font-bold uppercase tracking-wide text-[#8c877f]">Account</h2>
            <ul className="divide-y divide-[#eee9e2]">
              <InfoRow icon={<CalendarDays size={16} />} label="Member since" value={fmtDate(person.created_at)} />
              <InfoRow icon={<Clock size={16} />} label="Activity" value={<ActivityText person={person} />} />
              <InfoRow icon={<ShieldCheck size={16} />} label="Account" value={active ? "Can sign in" : "Turned off by an admin"} />
            </ul>
          </section>
        </div>
        {extra}
      </div>
    </article>
  );
}
