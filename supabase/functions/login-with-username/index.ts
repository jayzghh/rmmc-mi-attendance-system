// Sign in with "username + password" without ever showing anyone's email.
//
// The browser sends { identifier, password, captchaToken? }. This function
// looks up the email for a username on the server, signs in with Supabase
// Auth, and returns only the session. A wrong username and a wrong password
// give the SAME answer, so nobody can use this to find out who has an account
// or what their email is.
import { createClient } from "npm:@supabase/supabase-js@2";

const URL_ = Deno.env.get("SUPABASE_URL") ?? "";
function key(legacy: string, modern: string): string {
  const v = Deno.env.get(legacy);
  if (v) return v;
  try {
    return JSON.parse(Deno.env.get(modern) ?? "{}").default ?? "";
  } catch {
    return "";
  }
}
const SERVICE = key("SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_SECRET_KEYS");
const ANON = key("SUPABASE_ANON_KEY", "SUPABASE_PUBLISHABLE_KEYS");

// Only your own site may call this from a browser.
// Set ALLOWED_ORIGINS (comma separated) in Edge Function secrets when you deploy,
// e.g. "https://rmmc-attendance.netlify.app". Localhost is allowed for development.
// The live site is always allowed, even if the secret is missing or outdated.
const SITE_ORIGIN = "https://faculty-depthub.netlify.app";
const ALLOWED = [
  SITE_ORIGIN,
  ...(Deno.env.get("ALLOWED_ORIGINS") ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
];
function originOk(origin: string): boolean {
  if (!origin) return false;
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return true;
  return ALLOWED.includes(origin);
}
function cors(origin: string): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": originOk(origin) ? origin : "null",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    Vary: "Origin",
  };
}

// Best-effort throttle per IP (each function instance): 8 tries / minute.
const hits = new Map<string, number[]>();
function limited(ip: string): boolean {
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < 60_000);
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 5000) hits.clear();
  return recent.length > 8;
}

const GENERIC = "Incorrect username/Gmail or password.";

Deno.serve(async (req) => {
  const origin = req.headers.get("origin") ?? "";
  const headers = { ...cors(origin), "Content-Type": "application/json" };
  const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers });

  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "POST") return reply(405, { error: "Method not allowed" });
  if (!originOk(origin)) return reply(403, { error: "Not allowed" });
  if (!URL_ || !SERVICE || !ANON) return reply(500, { error: "Sign-in is not set up on the server." });

  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
  if (limited(ip)) return reply(429, { error: "Too many attempts. Please wait a minute and try again." });

  let body: { identifier?: unknown; password?: unknown; captchaToken?: unknown };
  try {
    body = await req.json();
  } catch {
    return reply(400, { error: "Bad request" });
  }
  const identifier = typeof body.identifier === "string" ? body.identifier.trim() : "";
  const password = typeof body.password === "string" ? body.password : "";
  const captchaToken = typeof body.captchaToken === "string" ? body.captchaToken : undefined;
  if (!identifier || !password || identifier.length > 254 || password.length > 200) return reply(400, { error: GENERIC });

  let email = identifier;
  if (!identifier.includes("@")) {
    const username = identifier.toLowerCase();
    if (!/^[a-z0-9._]{3,30}$/.test(username)) return reply(400, { error: GENERIC });
    const admin = createClient(URL_, SERVICE, { auth: { autoRefreshToken: false, persistSession: false } });
    const { data } = await admin.from("profiles").select("email").ilike("username", username).maybeSingle();
    if (!data?.email) {
      // Same wait as a real check so the timing doesn't give it away.
      await new Promise((r) => setTimeout(r, 250 + Math.random() * 250));
      return reply(400, { error: GENERIC });
    }
    email = data.email as string;
  }

  const auth = createClient(URL_, ANON, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data, error } = await auth.auth.signInWithPassword({ email, password, ...(captchaToken ? { options: { captchaToken } } : {}) });
  if (error || !data.session) {
    const msg = (error?.message ?? "").toLowerCase();
    if (msg.includes("email not confirmed")) return reply(400, { error: "Please verify your email before signing in.", code: "email_not_confirmed" });
    if (msg.includes("captcha")) return reply(400, { error: "Please complete the security check and try again.", code: "captcha" });
    return reply(400, { error: GENERIC });
  }
  return reply(200, {
    access_token: data.session.access_token,
    refresh_token: data.session.refresh_token,
  });
});
