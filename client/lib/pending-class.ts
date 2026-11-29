/**
 * Hand-off from Subject loads to Take attendance: the class the instructor
 * picked opens already selected. Kept for this browser tab only and used once.
 */
const KEY = "rmmc-pending-class";

export function setPendingClass(classId: string): void {
  try {
    sessionStorage.setItem(KEY, classId);
  } catch {
    /* storage blocked: the instructor picks the class by hand */
  }
}

export function takePendingClass(): string | null {
  try {
    const id = sessionStorage.getItem(KEY);
    if (id) sessionStorage.removeItem(KEY);
    return id;
  } catch {
    return null;
  }
}
