/**
 * Departments = workspaces.
 *
 * - Top admin: app_metadata.role === "admin" and NO app_metadata.department_id.
 *   Sees every department and can switch between them ("All departments").
 * - Department admin: role "admin" WITH app_metadata.department_id. The
 *   database (RLS, see database/supabase-departments-step2-rls-migration.sql)
 *   already hides every other department; the client additionally locks the
 *   active department to theirs.
 *
 * The active department lives in a tiny external store so any hook
 * (useAdminAcademy) can read it without importing UI code. This module must
 * never import academic.ts (academic.ts imports this file).
 */
import { useEffect, useSyncExternalStore } from "react";
import { supabase } from "@/lib/supabase";

export interface Department {
  id: string;
  name: string;
  created_at?: string;
}

type AppMetaUser = { app_metadata?: Record<string, unknown> | null } | null | undefined;
type DepartmentClient = typeof supabase;

const STORAGE_KEY = "rmmc.activeDepartment";
/** Stored when the top admin explicitly picks "All departments". */
const ALL_CHOSEN = "all";
export const DEPARTMENT_NAME_MAX = 80;

/** The department id embedded in a department admin's trusted JWT claim, or null. */
export function adminDepartmentId(user: AppMetaUser): string | null {
  const raw = user?.app_metadata?.department_id;
  return typeof raw === "string" && raw.trim() ? raw.trim() : null;
}

/** A top admin's own "home" department: the one they may change (JWT claim). */
export function homeDepartmentId(user: AppMetaUser): string | null {
  const raw = user?.app_metadata?.home_department_id;
  return typeof raw === "string" && raw.trim() ? raw.trim() : null;
}

/** The single department this admin may change, or null (view only everywhere). */
export function writableDepartmentId(user: AppMetaUser): string | null {
  return adminDepartmentId(user) ?? homeDepartmentId(user);
}

/**
 * Can this admin change data in the department being viewed?
 * Department heads: always (they only ever see their own).
 * Top admin: only inside their home department; elsewhere it is view only.
 */
export function canEditDepartment(user: AppMetaUser, activeDepartmentId: string | null): boolean {
  if (user?.app_metadata?.role !== "admin") return false;
  if (adminDepartmentId(user)) return true;
  const home = homeDepartmentId(user);
  return !!home && activeDepartmentId === home;
}

/** True for an admin that is NOT tied to one department (sees all). */
export function isTopAdminUser(user: AppMetaUser): boolean {
  return user?.app_metadata?.role === "admin" && adminDepartmentId(user) === null;
}

export class DepartmentRequiredError extends Error {
  constructor() {
    super("Choose a department first (top of the page), then try again.");
    this.name = "DepartmentRequiredError";
  }
}

/** Pure helper: keep rows of one department. A null id means "all". */
export function filterByDepartment<T extends { department_id?: string | null }>(
  rows: T[],
  departmentId: string | null
): T[] {
  if (!departmentId) return rows;
  return rows.filter((row) => row.department_id === departmentId);
}

export function cleanDepartmentName(input: string): string {
  return input.replace(/\s+/g, " ").trim().slice(0, DEPARTMENT_NAME_MAX);
}

// ---------------------------------------------------------------------------
// External store: active department + cached department list.
// ---------------------------------------------------------------------------
interface StoreState {
  departments: Department[];
  loaded: boolean;
  /** Top admin's choice. null = All departments. */
  activeId: string | null;
  /** Set for department admins; always wins over activeId. */
  lockedId: string | null;
  /** Top admin's home department (the one they run themselves). */
  homeId: string | null;
}

function readStoredActive(): string | null {
  try {
    const value = window.localStorage.getItem(STORAGE_KEY);
    return value && value.trim() && value !== ALL_CHOSEN ? value : null;
  } catch {
    return null;
  }
}

function writeStoredActive(id: string | null) {
  try {
    window.localStorage.setItem(STORAGE_KEY, id ?? ALL_CHOSEN);
  } catch {
    /* storage unavailable: the choice just will not persist */
  }
}

let state: StoreState = {
  departments: [],
  loaded: false,
  activeId: typeof window === "undefined" ? null : readStoredActive(),
  lockedId: null,
  homeId: null,
};
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Department the app should currently scope to (null = all). */
export function getActiveDepartmentId(): string | null {
  return state.lockedId ?? state.activeId;
}

export function getDepartmentsSnapshot(): Department[] {
  return state.departments;
}

export function setActiveDepartmentId(id: string | null) {
  if (state.lockedId) return; // department admins cannot leave their department
  if (state.activeId === id) return;
  state = { ...state, activeId: id };
  writeStoredActive(id);
  emit();
}

/** Top admin's home department: where rows are created from "All departments". */
export function setHomeDepartment(id: string | null) {
  if (state.homeId === id) return;
  // The top admin starts in their own department (e.g. BS Information
  // Technology) until they deliberately choose "All departments".
  let activeId = state.activeId;
  if (id && !activeId) {
    let chosenAll = false;
    try {
      chosenAll = window.localStorage.getItem(STORAGE_KEY) === ALL_CHOSEN;
    } catch {
      /* ignore */
    }
    if (!chosenAll) activeId = id;
  }
  state = { ...state, homeId: id, activeId };
  emit();
}

/** Called once the signed-in admin is known. Pass null for the top admin. */
export function setLockedDepartment(id: string | null) {
  if (state.lockedId === id) return;
  state = { ...state, lockedId: id };
  emit();
}

export function setDepartmentsCache(departments: Department[]) {
  // Forget a stored choice that no longer exists (deleted/renamed database).
  const activeId =
    state.activeId && departments.some((d) => d.id === state.activeId) ? state.activeId : null;
  if (activeId !== state.activeId) {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* ignore */
    }
  }
  state = { ...state, departments, loaded: true, activeId };
  emit();
}

/** Test helper: reset the store. */
export function __resetDepartmentStore(next: Partial<StoreState> = {}) {
  state = { departments: [], loaded: false, activeId: null, lockedId: null, homeId: null, ...next };
  emit();
}

export function useActiveDepartmentId(): string | null {
  return useSyncExternalStore(
    subscribe,
    () => state.lockedId ?? state.activeId,
    () => null
  );
}

export function useDepartmentList(): Department[] {
  return useSyncExternalStore(subscribe, () => state.departments, () => state.departments);
}

/** Name of one department (loads the list once if needed). Empty until known. */
export function useDepartmentName(id: string | null | undefined): string {
  const list = useDepartmentList();
  const loaded = useSyncExternalStore(subscribe, () => state.loaded, () => false);
  useEffect(() => {
    if (id && !loaded) void fetchDepartments().catch(() => undefined);
  }, [id, loaded]);
  return id ? list.find((d) => d.id === id)?.name ?? "" : "";
}

// ---------------------------------------------------------------------------
// Database access
// ---------------------------------------------------------------------------
export async function fetchDepartments(client: DepartmentClient = supabase): Promise<Department[]> {
  const { data, error } = await client.from("departments").select("id,name,created_at").order("name");
  if (error) throw new Error(error.message || "Could not load departments.");
  const list = (data ?? []) as Department[];
  setDepartmentsCache(list);
  return list;
}

export async function createDepartment(client: DepartmentClient, name: string): Promise<Department> {
  const clean = cleanDepartmentName(name);
  if (!clean) throw new Error("Enter a department name.");
  const { data, error } = await client.from("departments").insert({ name: clean }).select("id,name,created_at").single();
  if (error) {
    if (String((error as { code?: string }).code) === "23505") {
      throw new Error(`A department named "${clean}" already exists.`);
    }
    throw new Error(error.message || "Could not create the department.");
  }
  await fetchDepartments(client);
  return data as Department;
}

export async function renameDepartment(client: DepartmentClient, id: string, name: string): Promise<void> {
  const clean = cleanDepartmentName(name);
  if (!clean) throw new Error("Enter a department name.");
  const { error } = await client.from("departments").update({ name: clean }).eq("id", id);
  if (error) {
    if (String((error as { code?: string }).code) === "23505") {
      throw new Error(`A department named "${clean}" already exists.`);
    }
    throw new Error(error.message || "Could not rename the department.");
  }
  await fetchDepartments(client);
}

/**
 * Super admin only: make an existing account the head of a department
 * (database/supabase-assign-department-head-migration.sql). The database
 * checks who is calling; the person must sign in again to get the access.
 * Returns the department they headed before, if they were moved.
 */
export async function assignDepartmentHead(
  client: DepartmentClient,
  departmentId: string,
  userId: string,
): Promise<{ movedFrom: string | null }> {
  const { data, error } = await client.rpc("assign_department_head", { p_department: departmentId, p_user: userId });
  if (error) throw new Error(error.message || "Couldn't assign the department head.");
  const movedFrom = (data as { moved_from?: string | null } | null)?.moved_from ?? null;
  return { movedFrom };
}

/**
 * Department that rows created right now must belong to.
 * - A department admin or a top admin who picked a department: that one.
 * - A top admin on "All departments": the only department if there is exactly
 *   one; otherwise they must choose (throws DepartmentRequiredError) so no
 *   row is ever created without a department.
 * - No departments exist at all: null (rows stay unlabeled).
 */
export async function resolveDepartmentForNewRows(
  client: DepartmentClient = supabase
): Promise<string | null> {
  const active = getActiveDepartmentId();
  if (active) return active;
  if (state.homeId) return state.homeId;
  if (!state.loaded) {
    try {
      await fetchDepartments(client);
    } catch {
      return null;
    }
  }
  if (state.departments.length === 1) return state.departments[0].id;
  if (state.departments.length > 1) throw new DepartmentRequiredError();
  return null;
}

/** Hook form of canEditDepartment for the current view. */
export function useCanEditActiveDepartment(user: AppMetaUser): { canEdit: boolean; homeId: string | null; isTop: boolean } {
  const active = useActiveDepartmentId();
  return { canEdit: canEditDepartment(user, active), homeId: homeDepartmentId(user), isTop: isTopAdminUser(user) };
}

export function useHomeDepartmentId(): string | null {
  return useSyncExternalStore(subscribe, () => state.homeId, () => null);
}
