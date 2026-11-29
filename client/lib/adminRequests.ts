/**
 * Department-head requests.
 * A new user asks to manage a department; only the top admin can approve.
 * Approval runs in the database (SECURITY DEFINER functions), which writes the
 * trusted admin claim (app_metadata.role + department_id). The browser never
 * grants admin power itself.
 */
import { supabase } from "@/lib/supabase";
import { cleanDepartmentName } from "@/lib/departments";

export type AdminRequestStatus = "pending" | "approved" | "rejected";

export interface AdminRequest {
  id: string;
  user_id: string;
  department_name: string;
  status: AdminRequestStatus;
  department_id: string | null;
  decision_note: string | null;
  decided_at: string | null;
  created_at: string;
}

export interface AdminRequestWithPerson extends AdminRequest {
  person_name: string;
  person_email: string;
}

type Client = typeof supabase;

const COLUMNS = "id,user_id,department_name,status,department_id,decision_note,decided_at,created_at";

/** True when approving would put the requester into a department that already exists. */
export function requestJoinsExistingDepartment(departmentName: string, existingNames: string[]): boolean {
  const wanted = cleanDepartmentName(departmentName).toLowerCase();
  return !!wanted && existingNames.some((name) => name.trim().toLowerCase() === wanted);
}

function friendly(message: string | undefined, fallback: string): string {
  const text = (message ?? "").trim();
  if (!text) return fallback;
  // Database exception texts written for users are safe to show as they are.
  if (/top admin|already|department|not found|admin access/i.test(text)) return text;
  return fallback;
}

export async function requestDepartmentHead(departmentName: string, client: Client = supabase): Promise<string> {
  const clean = cleanDepartmentName(departmentName);
  if (clean.length < 2) throw new Error("Enter your department name.");
  const { data, error } = await client.rpc("request_department_head", { p_department_name: clean });
  if (error) throw new Error(friendly(error.message, "Could not send your request. Please try again."));
  return String(data);
}

/** The signed-in user's most recent request, or null. */
export async function fetchMyLatestRequest(userId: string, client: Client = supabase): Promise<AdminRequest | null> {
  const { data, error } = await client
    .from("admin_requests")
    .select(COLUMNS)
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(1);
  if (error) throw new Error(error.message || "Could not load your request.");
  return ((data ?? [])[0] as AdminRequest | undefined) ?? null;
}

/** Top admin: pending requests with the requester's name and email. */
export async function fetchPendingRequests(client: Client = supabase): Promise<AdminRequestWithPerson[]> {
  const { data, error } = await client
    .from("admin_requests")
    .select(COLUMNS)
    .eq("status", "pending")
    .order("created_at", { ascending: true });
  if (error) throw new Error(error.message || "Could not load requests.");
  const rows = (data ?? []) as AdminRequest[];
  if (rows.length === 0) return [];
  const { data: people } = await client
    .from("profiles")
    .select("id,full_name,email")
    .in("id", rows.map((r) => r.user_id));
  const byId = new Map((people ?? []).map((p: { id: string; full_name: string | null; email: string | null }) => [p.id, p]));
  return rows.map((r) => {
    const person = byId.get(r.user_id);
    return { ...r, person_name: person?.full_name?.trim() || "Unknown user", person_email: person?.email ?? "" };
  });
}

export async function approveRequest(id: string, client: Client = supabase): Promise<void> {
  const { error } = await client.rpc("approve_admin_request", { p_request_id: id });
  if (error) throw new Error(friendly(error.message, "Could not approve the request."));
}

export async function rejectRequest(id: string, note: string, client: Client = supabase): Promise<void> {
  const { error } = await client.rpc("reject_admin_request", { p_request_id: id, p_note: note.trim() || null });
  if (error) throw new Error(friendly(error.message, "Could not decline the request."));
}

export type DecisionEmailResult = { sent: boolean; to?: string; reason?: string };

/**
 * Email the requester (Gmail, via the send-approval-email Edge Function) after
 * an approve/decline. Never throws: the decision is already saved, so a mail
 * problem is reported, not treated as a failed approval.
 */
export async function sendDecisionEmail(id: string, client: Client = supabase): Promise<DecisionEmailResult> {
  try {
    const { data, error } = await client.functions.invoke("send-approval-email", { body: { requestId: id } });
    if (error) {
      let reason = error.message || "The email could not be sent.";
      const response = (error as { context?: Response }).context;
      if (response && typeof response.json === "function") {
        try {
          const body = await response.json();
          if (body?.error) reason = String(body.error);
        } catch {
          /* keep the generic reason */
        }
      }
      return { sent: false, reason };
    }
    if (data?.sent && data?.to) return { sent: true, to: String(data.to) };
    return { sent: false, reason: String(data?.error ?? "The email could not be sent.") };
  } catch (err) {
    return { sent: false, reason: err instanceof Error ? err.message : "The email could not be sent." };
  }
}
