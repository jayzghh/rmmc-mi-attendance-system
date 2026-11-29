import { useMemo, useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/lib/auth";
import { adminDepartmentId, isTopAdminUser } from "@/lib/departments";
import { fetchPeople, fetchPerson, isPersonId, type Person, type Viewer } from "@/lib/people";

export function useViewer(): Viewer {
  const { user, profile } = useAuth();
  const isAdmin = user?.app_metadata?.role === "admin";
  const claimDepartment = adminDepartmentId(user);
  return useMemo<Viewer>(
    () => ({
      id: user?.id ?? null,
      isAdmin,
      isTopAdmin: isTopAdminUser(user),
      departmentId: claimDepartment ?? profile?.department_id ?? null,
    }),
    [user, isAdmin, claimDepartment, profile?.department_id],
  );
}

export function usePeople() {
  return useQuery<Person[]>({ queryKey: ["people"], queryFn: () => fetchPeople(), staleTime: 60_000, refetchInterval: 60_000 });
}

export function usePerson(id: string | null) {
  return useQuery<Person | null>({
    queryKey: ["person", id],
    queryFn: () => fetchPerson(id as string),
    enabled: isPersonId(id),
    staleTime: 30_000,
  });
}

/* ---- tiny store: which person's profile popup is open ---- */

let openId: string | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function openProfile(id: string | null | undefined): void {
  if (!isPersonId(id)) return;
  openId = id;
  emit();
}

export function closeProfile(): void {
  openId = null;
  emit();
}

export function useOpenProfileId(): string | null {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => openId,
    () => null,
  );
}
