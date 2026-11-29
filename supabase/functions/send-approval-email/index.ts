// Sends a Gmail message to someone whose department-head (admin) request was
// just approved or declined.
//
// Secrets (Supabase → Edge Functions → Secrets):
//   GMAIL_USER          the Gmail address that sends the email
//   GMAIL_APP_PASSWORD  a Google "App password" for that Gmail (16 letters)
//   APP_URL             optional, e.g. https://your-site.netlify.app (adds a sign-in link)
// SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.
//
// Safety: only the top admin may call it, it only emails the person who made
// the request, and only for a decision made in the last 15 minutes.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { SMTPClient } from "https://deno.land/x/denomailer@1.6.0/mod.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function reply(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

function escapeHtml(text: string) {
  return text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply(405, { error: "Use POST." });

  const url = Deno.env.get("SUPABASE_URL")!;
  const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const gmailUser = Deno.env.get("GMAIL_USER") ?? "";
  const gmailPass = (Deno.env.get("GMAIL_APP_PASSWORD") ?? "").replace(/\s+/g, "");
  // The live site; APP_URL can override it if the site moves again.
  const appUrl = (Deno.env.get("APP_URL") || "https://faculty-depthub.netlify.app").replace(/\/+$/, "").replace("pitoynicelizgamay.netlify.app", "faculty-depthub.netlify.app");
  if (!gmailUser || !gmailPass) return reply(501, { error: "Email is not set up yet: add GMAIL_USER and GMAIL_APP_PASSWORD in Supabase Edge Function secrets." });

  // 1. Caller must be the top admin (admin claim with no department).
  const caller = createClient(url, anon, { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
  const { data: who, error: whoError } = await caller.auth.getUser();
  if (whoError || !who.user) return reply(401, { error: "Please sign in again." });
  const meta = (who.user.app_metadata ?? {}) as Record<string, unknown>;
  if (meta.role !== "admin" || meta.department_id) return reply(403, { error: "Only the top admin can send approval emails." });

  // 2. Load the decided request and the requester's email.
  let requestId = "";
  try {
    requestId = String((await req.json())?.requestId ?? "");
  } catch {
    /* handled below */
  }
  if (!/^[0-9a-f-]{36}$/i.test(requestId)) return reply(400, { error: "Missing request id." });

  const admin = createClient(url, service);
  const { data: request, error: requestError } = await admin
    .from("admin_requests")
    .select("id,user_id,department_name,status,decision_note,decided_at")
    .eq("id", requestId)
    .maybeSingle();
  if (requestError || !request) return reply(404, { error: "Request not found." });
  if (request.status !== "approved" && request.status !== "rejected") return reply(409, { error: "This request has not been decided yet." });
  const decidedAt = request.decided_at ? Date.parse(request.decided_at) : 0;
  if (!decidedAt || Date.now() - decidedAt > 15 * 60 * 1000) return reply(409, { error: "This decision is too old to email again." });

  const { data: person } = await admin.auth.admin.getUserById(request.user_id);
  const to = person?.user?.email ?? "";
  if (!to) return reply(404, { error: "That account has no email address." });
  const { data: profile } = await admin.from("profiles").select("full_name,first_name").eq("id", request.user_id).maybeSingle();
  const firstName = (profile?.first_name || profile?.full_name || "").trim().split(/\s+/)[0] || "there";

  // 3. Write and send the email.
  const approved = request.status === "approved";
  const dept = request.department_name;
  const subject = approved
    ? `You're approved as department head of ${dept}`
    : `Your department head request for ${dept}`;
  const lines = approved
    ? [
        `Hi ${firstName},`,
        `Good news: your request to manage ${dept} in the RMMC-MI Attendance Monitoring System was approved.`,
        "Sign out and sign in again to open your department. You'll start with an empty workspace, then add your subjects and classes.",
      ]
    : [
        `Hi ${firstName},`,
        `Your request to manage ${dept} in the RMMC-MI Attendance Monitoring System was not approved.`,
        request.decision_note ? `Note from the admin: ${request.decision_note}` : "If you think this is a mistake, please contact the system administrator.",
      ];
  const link = appUrl ? `${appUrl}/login` : "";
  const text = [...lines, link ? `Sign in: ${link}` : "", "", "RMMC-MI Attendance Monitoring System"].filter((l, i, a) => l || a[i - 1]).join("\n\n");
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#1b1f3b;max-width:520px">
    ${lines.map((l) => `<p>${escapeHtml(l)}</p>`).join("")}
    ${link && approved ? `<p><a href="${escapeHtml(link)}" style="display:inline-block;background:#1b1f3b;color:#fff;text-decoration:none;padding:10px 18px;border-radius:10px;font-weight:bold">Sign in</a></p>` : ""}
    <p style="color:#77736d;font-size:13px">RMMC-MI Attendance Monitoring System</p></div>`;

  const smtp = new SMTPClient({
    connection: { hostname: "smtp.gmail.com", port: 465, tls: true, auth: { username: gmailUser, password: gmailPass } },
  });
  try {
    await smtp.send({ from: `RMMC-MI Attendance <${gmailUser}>`, to, subject, content: text, html });
    await smtp.close();
  } catch (error) {
    try { await smtp.close(); } catch { /* ignore */ }
    const message = error instanceof Error ? error.message : String(error);
    const hint = /535|auth|username|password/i.test(message) ? " Check GMAIL_USER and GMAIL_APP_PASSWORD." : "";
    return reply(502, { error: `Gmail refused the email.${hint}` });
  }
  return reply(200, { sent: true, to });
});
