import { GlyphBin, GlyphEdit } from "@/components/glyphs";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { motion, MotionConfig } from "framer-motion";
import { ArrowRight, Buildings, ChalkboardTeacher, DotsThree, MagnifyingGlass, UserMinus, UserPlus, UsersThree } from "@phosphor-icons/react";
import { spotlight } from "@/components/academy/spotlight";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Check, Plus, X } from "@/components/icons";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/lib/auth";
import {
  assignDepartmentHead,
  createDepartment,
  fetchDepartments,
  renameDepartment,
  setActiveDepartmentId,
  useActiveDepartmentId,
  useDepartmentList,
  useHomeDepartmentId,
  type Department,
} from "@/lib/departments";
import { academyKeys } from "@/lib/academic";
import {
  approveRequest,
  fetchPendingRequests,
  rejectRequest,
  requestJoinsExistingDepartment,
  sendDecisionEmail,
  type AdminRequestWithPerson,
} from "@/lib/adminRequests";
import { usePeople } from "@/lib/usePeople";
import { displayName, type Person } from "@/lib/people";
import { Avatar } from "@/components/profile/ProfileView";
import PersonEmailLookup from "@/components/profile/PersonEmailLookup";
import { EmptyState, hueFor, monogram } from "@/components/academy/ui";

type Counts = Record<string, { classes: number; students: number; subjects: number }>;

async function headCount(table: "classes" | "students" | "subjects", departmentId: string): Promise<number> {
  const { count, error } = await supabase.from(table).select("id", { count: "exact", head: true }).eq("department_id", departmentId);
  if (error) throw new Error(error.message);
  return count ?? 0;
}

async function loadCounts(ids: string[]): Promise<Counts> {
  const out: Counts = {};
  await Promise.all(
    ids.map(async (id) => {
      const [classes, students, subjects] = await Promise.all([
        headCount("classes", id),
        headCount("students", id),
        headCount("subjects", id),
      ]);
      out[id] = { classes, students, subjects };
    }),
  );
  return out;
}

const firstName = (p: Person) => displayName(p).split(" ")[0];

/** Top admin only: create, rename and open department workspaces; assign and approve department heads. */
export default function DepartmentsPage() {
  const departments = useDepartmentList();
  const activeId = useActiveDepartmentId();
  const homeId = useHomeDepartmentId();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const people = usePeople();
  const { user } = useAuth();
  const selfId = user?.id ?? null;
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [assigning, setAssigning] = useState<Department | null>(null);

  const listQuery = useQuery({ queryKey: ["departments", "list"], queryFn: () => fetchDepartments(supabase), staleTime: 15_000 });
  const ids = departments.map((d) => d.id);
  const countsQuery = useQuery({
    queryKey: ["departments", "counts", ids.join(",")],
    queryFn: () => loadCounts(ids),
    enabled: ids.length > 0,
    staleTime: 15_000,
  });

  const requestsQuery = useQuery({ queryKey: ["departments", "requests"], queryFn: () => fetchPendingRequests(supabase), staleTime: 10_000 });
  const pending = requestsQuery.data ?? [];
  const [decidingId, setDecidingId] = useState<string | null>(null);

  const staff = useMemo(() => {
    const byDept = new Map<string, { heads: Person[]; instructors: Person[] }>();
    for (const p of people.data ?? []) {
      if (!p.department_id) continue;
      const entry = byDept.get(p.department_id) ?? { heads: [], instructors: [] };
      if (p.role === "admin") entry.heads.push(p);
      else if (p.role === "instructor") entry.instructors.push(p);
      byDept.set(p.department_id, entry);
    }
    return byDept;
  }, [people.data]);

  const peopleById = useMemo(() => new Map((people.data ?? []).map((p) => [p.id, p])), [people.data]);
  const nameOf = useMemo(() => new Map(departments.map((d) => [d.id, d.name])), [departments]);

  const decide = async (id: string, action: "approve" | "reject") => {
    if (decidingId) return;
    if (action === "reject" && !window.confirm("Decline this request?")) return;
    setDecidingId(id);
    try {
      if (action === "approve") await approveRequest(id);
      else await rejectRequest(id, "");
      const mail = await sendDecisionEmail(id);
      const done = action === "approve" ? "Approved" : "Request declined";
      if (mail.sent) toast.success(done, { description: `We emailed ${mail.to} to let them know.` });
      else toast.warning(done, { description: `Saved, but the email wasn't sent: ${mail.reason}` });
      await fetchDepartments(supabase);
      await queryClient.invalidateQueries({ queryKey: ["departments"] });
      await queryClient.invalidateQueries({ queryKey: ["people"] });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't save your decision.");
    } finally {
      setDecidingId(null);
    }
  };

  const afterChange = async () => {
    await queryClient.invalidateQueries({ queryKey: ["departments"] });
    await queryClient.invalidateQueries({ queryKey: academyKeys.all });
  };

  /** Make `person` the head of `department`. Returns false when it failed. */
  const assign = async (department: Department, person: Person): Promise<boolean> => {
    try {
      const { movedFrom } = await assignDepartmentHead(supabase, department.id, person.id);
      const from = movedFrom ? nameOf.get(movedFrom) : null;
      toast.success(`${displayName(person)} now heads ${department.name}`, {
        description: `${from ? `Moved from ${from}. ` : ""}They see it after they sign out and sign in again.`,
      });
      await queryClient.invalidateQueries({ queryKey: ["people"] });
      await queryClient.invalidateQueries({ queryKey: ["departments", "requests"] });
      return true;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't assign the department head.");
      return false;
    }
  };

  const add = async (name: string, head: Person | null): Promise<boolean> => {
    if (busy || !name.trim()) return false;
    setBusy(true);
    try {
      const made = await createDepartment(supabase, name);
      await afterChange();
      if (head) {
        const ok = await assign(made, head);
        if (!ok) toast.message(`${made.name} was added`, { description: "Assign its head from the department card." });
      } else {
        toast.success(`${made.name} added`, { description: "Assign its department head from the card when you're ready." });
      }
      setAdding(false);
      return true;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't add the department.");
      return false;
    } finally {
      setBusy(false);
    }
  };

  const [deleting, setDeleting] = useState<Department | null>(null);
  const [confirmText, setConfirmText] = useState("");
  const [removingHead, setRemovingHead] = useState<Person | null>(null);

  const doDelete = async () => {
    if (!deleting || busy) return;
    const counts = countsQuery.data?.[deleting.id];
    const hasData = !!counts && counts.classes + counts.subjects + counts.students > 0;
    setBusy(true);
    try {
      const { error } = await supabase.rpc("delete_department", { p_id: deleting.id, p_with_data: hasData });
      if (error) throw new Error(error.message);
      if (activeId === deleting.id) setActiveDepartmentId(null);
      toast.success(`${deleting.name} deleted`);
      setDeleting(null);
      setConfirmText("");
      await fetchDepartments(supabase);
      await afterChange();
      await queryClient.invalidateQueries({ queryKey: ["people"] });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't delete the department.");
    } finally {
      setBusy(false);
    }
  };

  const doRemoveHead = async () => {
    if (!removingHead || busy) return;
    setBusy(true);
    try {
      const { error } = await supabase.rpc("remove_department_head", { p_user: removingHead.id });
      if (error) throw new Error(error.message);
      toast.success(`${displayName(removingHead)} is no longer a department head`, { description: "They can still sign in as an instructor." });
      setRemovingHead(null);
      await queryClient.invalidateQueries({ queryKey: ["people"] });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't remove the access.");
    } finally {
      setBusy(false);
    }
  };

  const saveRename = async (id: string) => {
    if (busy) return;
    setBusy(true);
    try {
      await renameDepartment(supabase, id, editName);
      setEditingId(null);
      toast.success("Name saved");
      await afterChange();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't rename the department.");
    } finally {
      setBusy(false);
    }
  };

  const open = (id: string) => {
    setActiveDepartmentId(id);
    navigate("/dashboard");
  };

  const [query, setQuery] = useState("");
  const shown = departments.filter((d) => !query.trim() || d.name.toLowerCase().includes(query.trim().toLowerCase()));
  const headless = people.data ? departments.filter((d) => (staff.get(d.id)?.heads ?? []).length === 0).length : 0;

  return (
    <main className="px-4 py-6 sm:px-8 sm:py-8">
      <div className="mx-auto max-w-6xl">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <h1 className="font-head text-[28px] font-extrabold leading-[1.05] text-[#1b1f3b] sm:text-[34px]">Departments</h1>
            <p className="mt-1.5 max-w-2xl text-[15px] leading-relaxed text-[#6b675f]">
              Each department keeps its own classes, subjects and students. Its head signs in to that department only. You can open any of them.
            </p>
          </div>
          <button onClick={() => setAdding(true)} className="btn btn-primary">
            <Plus size={16} /> Add department
          </button>
        </div>

        {(pending.length > 0 || requestsQuery.error) && (
          <section className="mt-7 overflow-hidden rounded-[22px] border border-[#ecd9b4] bg-[#fff7ed]">
            <div className="flex items-center gap-3 border-b border-[#f1dfb6] px-5 py-4">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#f8f1e3] text-[#a8741a]"><UsersThree size={20} weight="duotone" /></span>
              <div className="min-w-0">
                <h2 className="font-head text-lg font-bold text-[#5c3f0b]">
                  {pending.length === 1 ? "1 person wants to head a department" : `${pending.length} people want to head a department`}
                </h2>
                <p className="text-sm text-[#7a5410]">They signed up as a department head. Approve to give them that department only; we email them your answer.</p>
              </div>
            </div>
            {requestsQuery.error && (
              <p className="px-5 pt-3 text-xs text-[#b4533c]">
                {requestsQuery.error instanceof Error ? requestsQuery.error.message : "Couldn't load requests."}{" "}
                <button className="font-semibold underline" onClick={() => void requestsQuery.refetch()}>Try again</button>
              </p>
            )}
            <ul className="grid gap-3 p-4 md:grid-cols-2">
              {pending.map((r) => (
                <RequestCard
                  key={r.id}
                  request={r}
                  person={peopleById.get(r.user_id)}
                  joinsExisting={requestJoinsExistingDepartment(r.department_name, departments.map((d) => d.name))}
                  busy={decidingId === r.id}
                  disabled={!!decidingId}
                  onDecide={(action) => void decide(r.id, action)}
                />
              ))}
            </ul>
          </section>
        )}

        {listQuery.error && (
          <p className="mt-5 rounded-xl bg-[#f9ece8] p-3 text-xs text-[#9a4532]">
            {listQuery.error instanceof Error ? listQuery.error.message : "Couldn't load departments."}{" "}
            <button className="font-semibold underline" onClick={() => void listQuery.refetch()}>Try again</button>
          </p>
        )}

        {departments.length > 0 && (
          <div className="mt-7 flex flex-wrap items-center gap-3">
            <p className="text-sm text-[#6b675f]">
              {departments.length === 1 ? "1 department" : `${departments.length} departments`}
              {headless > 0 && <>, <b className="text-[#9a6700]">{headless} without a head</b></>}
            </p>
            {departments.length > 3 && (
              <label className="ml-auto flex h-10 w-full max-w-xs items-center gap-2 rounded-xl border border-[#e4e0d9] bg-white px-3 text-[#a19c94] focus-within:border-[#3f51c5]">
                <MagnifyingGlass size={15} />
                <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search departments" className="w-full bg-transparent text-sm text-[#1b1f3b] outline-none placeholder:text-[#a19c94]" />
              </label>
            )}
          </div>
        )}

        <div className="mt-4">
          {departments.length === 0 && !listQuery.isLoading ? (
            <EmptyState
              title="No departments yet"
              body="Add your first department and choose its head. People can also sign up as a department head and ask to join one; you approve them here."
            />
          ) : (
            <MotionConfig reducedMotion="user">
              <ul className="grid gap-5 lg:grid-cols-2">
                {shown.length === 0 && <li className="rounded-2xl bg-white p-6 text-center text-sm text-[#8c877f] ring-1 ring-[#e8e4dd] lg:col-span-2">No department matches “{query}”.</li>}
                {shown.map((d, i) => (
                  <DepartmentCard
                    index={i}
                    key={d.id}
                    department={d}
                    counts={countsQuery.data?.[d.id]}
                    countsFailed={!!countsQuery.error}
                    heads={staff.get(d.id)?.heads ?? []}
                    instructors={staff.get(d.id)?.instructors ?? []}
                    peopleLoaded={!!people.data}
                    selfId={selfId}
                    isActive={activeId === d.id}
                    isHome={homeId === d.id}
                    editing={editingId === d.id}
                    editName={editName}
                    busy={busy}
                    onEditName={setEditName}
                    onStartEdit={() => { setEditingId(d.id); setEditName(d.name); }}
                    onCancelEdit={() => setEditingId(null)}
                    onSave={() => void saveRename(d.id)}
                    onOpen={() => open(d.id)}
                    onAssign={() => setAssigning(d)}
                    onDelete={() => { setDeleting(d); setConfirmText(""); }}
                    onRemoveHead={(h) => setRemovingHead(h)}
                  />
                ))}
              </ul>
            </MotionConfig>
          )}
        </div>
      </div>

      {adding && <AddDepartmentDialog busy={busy} selfId={selfId} onClose={() => setAdding(false)} onAdd={add} />}

      {assigning && (
        <AssignHeadDialog
          department={assigning}
          heads={(staff.get(assigning.id)?.heads ?? []).filter((h) => h.id !== selfId)}
          selfId={selfId}
          departmentName={(id) => nameOf.get(id) ?? "another department"}
          onClose={() => setAssigning(null)}
          onAssign={async (person) => {
            const ok = await assign(assigning, person);
            if (ok) setAssigning(null);
          }}
        />
      )}

      {deleting && (() => {
        const c = countsQuery.data?.[deleting.id];
        const hasData = !!c && c.classes + c.subjects + c.students > 0;
        const ok = !hasData || confirmText.trim().toLowerCase() === deleting.name.trim().toLowerCase();
        const goingHeads = (staff.get(deleting.id)?.heads ?? []).filter((h) => h.id !== selfId);
        return (
          <Modal label={`Delete ${deleting.name}`} onClose={() => setDeleting(null)}>
            <h2 className="font-head text-xl font-bold text-[#1b1f3b]">Delete {deleting.name}?</h2>
            {hasData ? (
              <>
                <p className="mt-2 text-sm leading-6 text-[#57534e]">
                  It still has <b>{c.classes}</b> classes, <b>{c.subjects}</b> subjects and <b>{c.students}</b> students. Deleting removes them and all their attendance. This cannot be undone.
                </p>
                <label className="mt-4 block text-xs font-semibold text-[#4b4a46]">Type <b>{deleting.name}</b> to confirm
                  <input value={confirmText} onChange={(e) => setConfirmText(e.target.value)} className="mt-1.5 h-10 w-full rounded-[10px] border border-[#e4e0d9] px-3 text-sm outline-none focus:border-[#b42318]" autoFocus />
                </label>
              </>
            ) : (
              <p className="mt-2 text-sm leading-6 text-[#57534e]">The department is empty, so nothing else is removed.</p>
            )}
            {goingHeads.length > 0 && (
              <div className="mt-3 flex items-center gap-2.5 rounded-xl bg-[#f8f1e3] px-3 py-2.5 text-xs text-[#7a5410]">
                <span className="flex -space-x-2">{goingHeads.slice(0, 3).map((h) => <Avatar key={h.id} person={h} size={26} className="avatar-ring" />)}</span>
                <span>{goingHeads.map((h) => displayName(h)).join(" and ")} {goingHeads.length === 1 ? "loses" : "lose"} department head access and can still sign in as an instructor.</span>
              </div>
            )}
            <div className="mt-6 flex justify-end gap-2">
              <button onClick={() => setDeleting(null)} className="btn btn-secondary">Keep department</button>
              <button disabled={!ok || busy} onClick={() => void doDelete()} className="btn bg-[#b42318] text-white hover:bg-[#9a1d14]">{busy ? "Deleting…" : "Delete department"}</button>
            </div>
          </Modal>
        );
      })()}

      {removingHead && (
        <Modal label="Remove department head" onClose={() => setRemovingHead(null)}>
          <div className="flex items-center gap-3">
            <Avatar person={removingHead} size={48} />
            <h2 className="font-head text-xl font-bold leading-tight text-[#1b1f3b]">Remove {displayName(removingHead)} as department head?</h2>
          </div>
          <p className="mt-3 text-sm leading-6 text-[#57534e]">They keep their account and can still sign in as an instructor. They must sign in again for the change to apply.</p>
          <div className="mt-6 flex justify-end gap-2">
            <button onClick={() => setRemovingHead(null)} className="btn btn-secondary">Keep as head</button>
            <button disabled={busy} onClick={() => void doRemoveHead()} className="btn btn-primary">Remove head access</button>
          </div>
        </Modal>
      )}
    </main>
  );
}

/* ------------------------------------------------------------------ */

function Modal({ label, onClose, children, wide = false }: { label: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);
  return createPortal(
    <div className="fixed inset-0 z-[300] grid place-items-center overflow-y-auto bg-[#111216]/55 p-4" role="dialog" aria-modal="true" aria-label={label} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`w-full ${wide ? "max-w-lg" : "max-w-md"} rounded-[22px] bg-white p-6 shadow-2xl motion-safe:animate-[fadeIn_.16s_ease-out]`}>{children}</div>
    </div>,
    document.body,
  );
}

/** What changes for this person if they become the head. Plain words, one line each. */
function headNotes(person: Person, department: Department, departmentName: (id: string) => string): { block: string | null; notes: string[] } {
  const first = firstName(person);
  if (person.role === "admin" && person.department_id === department.id) return { block: `${first} already heads ${department.name}.`, notes: [] };
  const notes: string[] = [];
  if (person.role === "admin" && person.department_id) notes.push(`${first} heads ${departmentName(person.department_id)} now. This moves them to ${department.name}.`);
  if (person.role === "instructor") notes.push(`${first} will open the department dashboard instead of the instructor pages.`);
  notes.push(`${first} gets a notification and sees ${department.name} after signing in again.`);
  return { block: null, notes };
}

function AssignHeadDialog({
  department,
  heads,
  selfId,
  departmentName,
  onClose,
  onAssign,
}: {
  department: Department;
  heads: Person[];
  selfId: string | null;
  departmentName: (id: string) => string;
  onClose: () => void;
  onAssign: (person: Person) => Promise<void>;
}) {
  const [picked, setPicked] = useState<Person | null>(null);
  const [saving, setSaving] = useState(false);
  const hue = hueFor(department.name);
  const check = picked ? headNotes(picked, department, departmentName) : null;
  return (
    <Modal label={`Assign a head for ${department.name}`} onClose={onClose} wide>
      <div className="flex items-start gap-4">
        <span className="font-head grid h-12 w-12 shrink-0 place-items-center rounded-2xl text-base font-extrabold" style={{ background: hue.ink, color: hue.wash }} aria-hidden>{monogram(department.name)}</span>
        <div className="min-w-0">
          <h2 className="font-head text-xl font-bold leading-tight text-[#1b1f3b]">{heads.length ? "Add a department head" : "Assign a department head"}</h2>
          <p className="mt-1 text-sm text-[#6b675f]">For <b className="text-[#1b1f3b]">{department.name}</b>. The head manages this department only: its classes, subjects, students and reports.</p>
        </div>
      </div>

      {heads.length > 0 && (
        <p className="mt-4 rounded-xl bg-[#f7f6f3] px-3.5 py-2.5 text-xs text-[#57534e]">
          {heads.map((h) => displayName(h)).join(" and ")} {heads.length === 1 ? "already heads" : "already head"} it. A department can have more than one head; to take access away, use Remove head in the card menu.
        </p>
      )}

      <div className="mt-5">
        <PersonEmailLookup value={picked} onChange={setPicked} selfId={selfId} label="Who will head it? Type a name or Gmail" autoFocus disabled={saving} />
      </div>

      {check && (
        <ul className="mt-3 space-y-1.5 text-xs leading-5">
          {check.block ? (
            <li className="rounded-lg bg-[#f8f1e3] px-3 py-2 font-semibold text-[#7a5410]">{check.block}</li>
          ) : (
            check.notes.map((n) => (
              <li key={n} className="flex gap-2 text-[#57534e]"><Check size={14} className="mt-0.5 shrink-0 text-[#2f7d4f]" />{n}</li>
            ))
          )}
        </ul>
      )}

      <div className="mt-6 flex justify-end gap-2">
        <button onClick={onClose} className="btn btn-secondary" disabled={saving}>Cancel</button>
        <button
          className="btn btn-primary"
          disabled={!picked || !!check?.block || saving}
          onClick={async () => {
            if (!picked) return;
            setSaving(true);
            await onAssign(picked);
            setSaving(false);
          }}
        >
          <UserPlus size={16} weight="bold" /> {saving ? "Assigning…" : picked ? `Make ${firstName(picked)} the head` : "Assign head"}
        </button>
      </div>
    </Modal>
  );
}

function AddDepartmentDialog({ busy, selfId, onClose, onAdd }: { busy: boolean; selfId: string | null; onClose: () => void; onAdd: (name: string, head: Person | null) => Promise<boolean> }) {
  const [name, setName] = useState("");
  const [head, setHead] = useState<Person | null>(null);
  const [withHead, setWithHead] = useState(false);
  const hue = hueFor(name);
  const blocked = head && head.role === "admin" && !head.department_id ? "This person is a super admin and already sees every department." : null;
  return (
    <Modal label="Add a department" onClose={onClose} wide>
      <form onSubmit={(e) => { e.preventDefault(); if (!blocked) void onAdd(name, withHead ? head : null); }}>
        <div className="flex items-center gap-4">
          <span className="font-head grid h-14 w-14 shrink-0 place-items-center rounded-2xl text-lg font-extrabold transition-colors" style={{ background: hue.ink, color: hue.wash }} aria-hidden>
            {name.trim() ? monogram(name) : <Buildings size={24} weight="duotone" />}
          </span>
          <div className="min-w-0">
            <h2 className="font-head text-xl font-bold text-[#1b1f3b]">Add a department</h2>
            <p className="text-sm text-[#6b675f]">It starts empty. Its head imports the classes, subjects and students.</p>
          </div>
        </div>
        <label className="mt-5 block">
          <span className="mb-1.5 block text-xs font-semibold text-[#4b4a46]">Department name</span>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={80}
            autoFocus
            placeholder="e.g. BS Criminology"
            className="h-11 w-full rounded-xl border border-[#e4e0d9] bg-white px-3 text-sm text-[#1b1f3b] outline-none placeholder:text-[#b3aea6] focus:border-[#3f51c5]"
          />
        </label>

        {withHead ? (
          <div className="mt-4">
            <PersonEmailLookup value={head} onChange={setHead} selfId={selfId} label="Department head — type a name or Gmail" disabled={busy} />
            {blocked && <p className="mt-2 rounded-lg bg-[#f8f1e3] px-3 py-2 text-xs font-semibold text-[#7a5410]">{blocked}</p>}
            <button type="button" onClick={() => { setWithHead(false); setHead(null); }} className="mt-2 text-xs font-semibold text-[#77736d] hover:text-[#1b1f3b]">Choose the head later</button>
          </div>
        ) : (
          <button type="button" onClick={() => setWithHead(true)} className="mt-4 flex w-full items-center gap-3 rounded-2xl border-2 border-dashed border-[#d8d4cc] px-4 py-3 text-left transition hover:border-[#c9cde8] hover:bg-[#f4f2ee]">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#eef0fc] text-[#3f51c5]"><UserPlus size={18} weight="bold" /></span>
            <span className="text-sm">
              <b className="block text-[#1b1f3b]">Choose its head now</b>
              <span className="text-xs text-[#8c877f]">Optional. You can also do it later from the card.</span>
            </span>
          </button>
        )}

        <div className="mt-6 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="btn btn-secondary">Cancel</button>
          <button type="submit" disabled={busy || !name.trim() || !!blocked} className="btn btn-primary">
            {busy ? "Adding…" : withHead && head ? `Add and make ${firstName(head)} the head` : "Add department"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function RequestCard({
  request,
  person,
  joinsExisting,
  busy,
  disabled,
  onDecide,
}: {
  request: AdminRequestWithPerson;
  person?: Person;
  joinsExisting: boolean;
  busy: boolean;
  disabled: boolean;
  onDecide: (action: "approve" | "reject") => void;
}) {
  const who = person ?? { full_name: request.person_name, username: null, email: request.person_email, avatar_url: null };
  const hue = hueFor(request.department_name);
  return (
    <li className="flex flex-col gap-3 rounded-2xl bg-white p-4 ring-1 ring-[#e8e4dd]">
      <div className="flex items-center gap-3">
        <Avatar person={who} size={44} />
        <div className="min-w-0 flex-1">
          <strong className="block truncate text-sm text-[#1b1f3b]">{request.person_name || displayName(who)}</strong>
          <span className="block truncate text-xs text-[#8c877f]">{request.person_email}</span>
        </div>
        <ArrowRight size={16} className="shrink-0 text-[#b3aea6]" aria-hidden />
        <span className="font-head grid h-11 w-11 shrink-0 place-items-center rounded-xl text-sm font-extrabold" style={{ background: hue.wash, color: hue.ink }} title={request.department_name} aria-hidden>{monogram(request.department_name)}</span>
      </div>
      <p className="text-xs text-[#4b4a46]">
        Wants to head <strong className="text-[#1b1f3b]">{request.department_name}</strong>.
        {joinsExisting ? " It already exists, so they'll see its current data." : " A new department will be created."}
      </p>
      <div className="flex justify-end gap-2">
        <button disabled={disabled} onClick={() => onDecide("reject")} className="btn btn-quiet btn-sm text-[#77736d]">Decline</button>
        <button disabled={disabled} onClick={() => onDecide("approve")} className="btn btn-primary btn-sm">
          {busy ? "Saving…" : "Approve"}
        </button>
      </div>
    </li>
  );
}

function DepartmentCard({
  index,
  department,
  counts,
  countsFailed,
  heads,
  instructors,
  peopleLoaded,
  selfId,
  isActive,
  isHome,
  editing,
  editName,
  busy,
  onEditName,
  onStartEdit,
  onCancelEdit,
  onSave,
  onOpen,
  onAssign,
  onDelete,
  onRemoveHead,
}: {
  index: number;
  department: Department;
  counts?: { classes: number; students: number; subjects: number };
  countsFailed: boolean;
  heads: Person[];
  instructors: Person[];
  peopleLoaded: boolean;
  selfId: string | null;
  isActive: boolean;
  isHome: boolean;
  editing: boolean;
  editName: string;
  busy: boolean;
  onEditName: (value: string) => void;
  onStartEdit: () => void;
  onCancelEdit: () => void;
  onSave: () => void;
  onOpen: () => void;
  onAssign: () => void;
  onDelete: () => void;
  onRemoveHead: (head: Person) => void;
}) {
  const hue = hueFor(department.name);
  const mono = monogram(department.name);
  const figure = (value: number | undefined) => (value === undefined ? (countsFailed ? "–" : "…") : value);
  const [menu, setMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => { if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenu(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setMenu(false); };
    document.addEventListener("mousedown", close);
    window.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", close); window.removeEventListener("keydown", esc); };
  }, [menu]);
  // You (the super admin) show as "you" and can't be removed here.
  const others = heads.filter((h) => h.id !== selfId);
  const me = heads.find((h) => h.id === selfId) ?? null;
  const lead = others[0] ?? me;

  return (
    <motion.li
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.32, delay: Math.min(index, 8) * 0.05, ease: [0.22, 1, 0.36, 1] }}
      onMouseMove={spotlight}
      className="spot-card relative flex flex-col rounded-[22px] bg-white ring-1 ring-[#e8e4dd]"
      style={{ ...(isActive ? { boxShadow: `0 0 0 2px ${hue.ink}` } : {}), zIndex: menu ? 30 : undefined }}
    >
      {/* Crest: the department's colour, with its letters set large behind the name. */}
      <div className="relative rounded-t-[22px] px-5 pb-5 pt-5" style={{ background: hue.wash }}>
        {/* Only the big letters are clipped, so the ⋯ menu can open past the crest. */}
        <span aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden rounded-t-[22px]">
          <span className="font-head absolute -bottom-7 right-2 select-none text-[120px] font-extrabold leading-none tracking-tight opacity-[0.13]" style={{ color: hue.ink }}>
            {mono}
          </span>
        </span>
        <div className="relative flex items-start gap-4">
          <span className="font-head grid h-14 w-14 shrink-0 place-items-center rounded-2xl text-lg font-extrabold shadow-[0_10px_20px_-12px_rgba(27,31,59,.7)]" style={{ background: hue.ink, color: hue.wash }} aria-hidden>
            {mono}
          </span>
          <div className="min-w-0 flex-1 pt-0.5">
            {editing ? (
              <div className="flex items-center gap-1.5">
                <input
                  value={editName}
                  onChange={(event) => onEditName(event.target.value)}
                  maxLength={80}
                  autoFocus
                  aria-label="Department name"
                  className="h-10 min-w-0 flex-1 rounded-xl bg-white px-3 text-sm font-semibold text-[#1b1f3b] outline-none ring-1 ring-[#e4e0d9] focus:ring-[#3f51c5]"
                  onKeyDown={(event) => {
                    if (event.key === "Enter") onSave();
                    if (event.key === "Escape") onCancelEdit();
                  }}
                />
                <button disabled={busy} onClick={onSave} className="btn btn-primary btn-sm"><Check size={15} /> Save</button>
                <button onClick={onCancelEdit} className="btn btn-quiet btn-sm" aria-label="Cancel"><X size={15} /></button>
              </div>
            ) : (
              <>
                <h2 className="font-head text-[22px] font-extrabold leading-[1.1] text-[#1b1f3b]">{department.name}</h2>
                {isActive && <p className="mt-1.5 inline-flex rounded-full bg-white px-2.5 py-0.5 text-xs font-semibold" style={{ color: hue.ink }}>You're viewing this one</p>}
              </>
            )}
          </div>
          {!editing && (
            <div className="relative" ref={menuRef}>
              <button onClick={() => setMenu((v) => !v)} aria-haspopup="menu" aria-expanded={menu} aria-label={`More for ${department.name}`} className="grid h-9 w-9 place-items-center rounded-xl bg-white/60 text-[#57534e] hover:bg-white hover:text-[#1b1f3b]">
                <DotsThree size={22} weight="bold" />
              </button>
              {menu && (
                <div role="menu" className="absolute right-0 top-11 z-20 w-60 overflow-hidden rounded-xl border border-[#e8e4dd] bg-white py-1 shadow-[0_16px_40px_-18px_rgba(27,31,59,.55)]">
                  <button role="menuitem" onClick={() => { setMenu(false); onStartEdit(); }} className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-sm text-[#1b1f3b] hover:bg-[#f4f2ee]"><GlyphEdit size={16} /> Rename</button>
                  <button role="menuitem" onClick={() => { setMenu(false); onAssign(); }} className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-sm text-[#1b1f3b] hover:bg-[#f4f2ee]"><UserPlus size={16} /> {others.length ? "Add another head" : "Assign a head"}</button>
                  {others.map((h) => (
                    <button key={h.id} role="menuitem" onClick={() => { setMenu(false); onRemoveHead(h); }} className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-sm text-[#1b1f3b] hover:bg-[#f4f2ee]"><UserMinus size={16} /> Remove {firstName(h)} as head</button>
                  ))}
                  {!isHome && <button role="menuitem" onClick={() => { setMenu(false); onDelete(); }} className="flex w-full items-center gap-2.5 border-t border-[#f0ece6] px-3.5 py-2.5 text-left text-sm text-[#b42318] hover:bg-[#fbf1ee]"><GlyphBin size={16} /> Delete department</button>}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Who runs it */}
      <div className="px-5 pt-4">
        {!peopleLoaded ? (
          <div className="h-[60px] rounded-2xl bg-[#f7f6f3]" aria-hidden />
        ) : lead ? (
          <div>
            <p className="text-xs font-semibold text-[#8c877f]">{others.length === 0 ? "Super admin, your home department" : others.length > 1 ? "Department heads" : "Department head"}</p>
            <ul className="mt-2 space-y-2">
              {(others.length ? others : [lead]).map((h) => (
                <li key={h.id} className="flex items-center gap-3">
                  <Avatar person={h} size={44} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[15px] font-bold text-[#1b1f3b]">{displayName(h)}{h.id === selfId ? " (you)" : ""}</p>
                    {h.email && <p className="truncate text-xs text-[#8c877f]">{h.email}</p>}
                  </div>
                  {h.id !== selfId && (
                    <button onClick={() => onRemoveHead(h)} className="btn btn-quiet btn-sm shrink-0 text-[#57534e]" title={`Take away ${firstName(h)}'s department head access`}>
                      <UserMinus size={15} /> Remove
                    </button>
                  )}
                </li>
              ))}
            </ul>
            <button onClick={onAssign} className="mt-2 inline-flex items-center gap-1.5 rounded-lg py-1 text-[13px] font-semibold text-[#3f51c5] hover:underline">
              <UserPlus size={15} weight="bold" /> {others.length ? "Add another head" : "Assign a department head"}
            </button>
          </div>
        ) : (
          <button onClick={onAssign} className="group flex w-full items-center gap-3 rounded-2xl border-2 border-dashed border-[#d8d4cc] px-4 py-3 text-left transition hover:border-[#c9cde8] hover:bg-[#f4f2ee]">
            <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-[#eef0fc] text-[#3f51c5] transition group-hover:scale-105"><UserPlus size={22} weight="bold" /></span>
            <span className="min-w-0">
              <b className="block text-[15px] text-[#1b1f3b]">Assign a department head</b>
              <span className="block text-xs text-[#8c877f]">Nobody runs this department yet. Pick anyone who has an account.</span>
            </span>
          </button>
        )}
      </div>

      {/* What it holds */}
      <dl className="mx-5 mt-4 grid grid-cols-3 divide-x divide-[#f1eee9] rounded-2xl bg-[#f7f6f3]">
        {[
          { label: "Classes", value: figure(counts?.classes) },
          { label: "Subjects", value: figure(counts?.subjects) },
          { label: "Students", value: figure(counts?.students) },
        ].map((f) => (
          <div key={f.label} className="flex flex-col-reverse px-4 py-3">
            <dt className="text-xs text-[#8c877f]">{f.label}</dt>
            <dd className="font-head text-2xl font-extrabold tabular-nums text-[#1b1f3b]">{f.value}</dd>
          </div>
        ))}
      </dl>

      <div className="mt-auto flex flex-wrap items-center justify-between gap-3 px-5 py-4">
        <div className="flex min-w-0 items-center gap-2.5 text-sm text-[#57534e]">
          {instructors.length > 0 ? (
            <>
              <span className="flex -space-x-2">
                {instructors.slice(0, 5).map((p) => <Avatar key={p.id} person={p} size={28} className="avatar-ring" />)}
              </span>
              <span><b className="text-[#1b1f3b]">{instructors.length}</b> {instructors.length === 1 ? "instructor" : "instructors"}</span>
            </>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-[#8c877f]"><ChalkboardTeacher size={18} weight="duotone" /> {peopleLoaded ? "No instructors yet" : ""}</span>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          <button
            onClick={onDelete}
            disabled={isHome}
            title={isHome ? "This is your home department, so it can't be deleted." : `Delete ${department.name}`}
            className="btn btn-quiet hover:bg-[#fbf1ee]"
            style={{ color: "var(--reg-missed)" }}
          >
            <GlyphBin size={16} /> Delete
          </button>
          <button onClick={onOpen} className={isActive ? "btn btn-secondary" : "btn btn-primary"}>
            {isActive ? "Go to its dashboard" : "Open department"} <ArrowRight size={15} weight="bold" />
          </button>
        </div>
      </div>
    </motion.li>
  );
}
