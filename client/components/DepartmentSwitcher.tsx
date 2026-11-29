import { Building2 } from "@/components/icons";
import { setActiveDepartmentId, useActiveDepartmentId, useDepartmentList, useHomeDepartmentId } from "@/lib/departments";

/**
 * Top-admin workspace switcher. Department admins never see it: the database
 * already limits them to one department and the client locks them to it.
 */
export function DepartmentSwitcher({ locked }: { locked: boolean }) {
  const departments = useDepartmentList();
  const activeId = useActiveDepartmentId();
  const homeId = useHomeDepartmentId();

  if (locked) {
    const own = departments.find((d) => d.id === activeId);
    return (
      <span className="hidden items-center gap-1.5 rounded-lg bg-[#f4f1ec] px-3 py-2 text-[11px] font-semibold text-[#5b574f] sm:inline-flex" title="Your department">
        <Building2 size={13} />
        {own?.name ?? "Your department"}
      </span>
    );
  }

  if (departments.length === 0) return null;

  return (
    <label className="inline-flex min-w-0 items-center gap-1.5 rounded-lg bg-[#f4f1ec] px-2.5 py-1.5 text-[11px] font-semibold text-[#5b574f]">
      <Building2 size={13} className="hidden shrink-0 sm:block" />
      <span className="sr-only">Department</span>
      <select
        value={activeId ?? ""}
        onChange={(event) => setActiveDepartmentId(event.target.value || null)}
        className="max-w-[96px] cursor-pointer truncate sm:max-w-[170px] bg-transparent outline-none"
        aria-label="Switch department"
      >
        <option value="">All departments (overview)</option>
        {departments.map((d) => (
          <option key={d.id} value={d.id}>{d.name}{d.id === homeId ? " (yours)" : " (view only)"}</option>
        ))}
      </select>
    </label>
  );
}
