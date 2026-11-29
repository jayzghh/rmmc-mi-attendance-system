import type { RequestHandler } from "express";

// NOTE: intentionally not importing from "@shared/api" here: server routes
// are pulled into vite.config.ts, where the "@shared" alias is unavailable.
// This mirrors normalizeUsername() in shared/api.ts (single source of
// behavior documented there).
function normalizeUsername(username: string): string {
  return (username || "").trim().toLowerCase();
}

// POST /api/auth/resolve-login  { identifier: string } -> { email: string }
// Secure server-side username -> email lookup for "Username or Gmail" login.
// Uses the Supabase SERVICE-ROLE key (server env only, never VITE_/frontend).
// In-memory per-IP rate limiting to prevent username/email enumeration.
//
// Requires env: SUPABASE_URL (or VITE_SUPABASE_URL) + SUPABASE_SERVICE_ROLE_KEY.
// If the service-role key is not configured, responds 501 and the client
// falls back to a direct (RLS-governed) single-row lookup with docs guidance.

const WINDOW_MS = 60_000;
const MAX_REQUESTS_PER_WINDOW = 10;
const hits = new Map<string, number[]>();

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < WINDOW_MS);
  recent.push(now);
  hits.set(ip, recent);
  return recent.length > MAX_REQUESTS_PER_WINDOW;
}

export const handleResolveLogin: RequestHandler = async (req, res) => {
  try {
    const ip = (req.ip || req.socket?.remoteAddress || "unknown").toString();
    if (isRateLimited(ip)) {
      res.status(429).json({ error: "Too many attempts. Please wait a moment and try again." });
      return;
    }

    const identifier = typeof req.body?.identifier === "string" ? req.body.identifier.trim() : "";
    if (!identifier) {
      res.status(400).json({ error: "Enter your username or Gmail." });
      return;
    }

    // Email identifiers need no lookup: Supabase authenticates email directly.
    if (identifier.includes("@")) {
      res.json({ email: identifier });
      return;
    }

    const normalized = normalizeUsername(identifier);
    if (normalized.length < 3 || normalized.length > 30) {
      // Generic response: do not reveal whether a username exists.
      res.status(404).json({ error: "Incorrect username or Gmail." });
      return;
    }

    const supabaseUrl = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL ?? "";
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
    if (!supabaseUrl || !serviceRoleKey) {
      res.status(501).json({
        error: "Username lookup is not configured on the server.",
        code: "LOOKUP_NOT_CONFIGURED",
      });
      return;
    }

    const { createClient } = await import("@supabase/supabase-js");
    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { data, error } = await admin
      .from("profiles")
      .select("email")
      .ilike("username", normalized)
      .maybeSingle();

    if (error || !data?.email) {
      // Generic response: do not reveal whether a username exists.
      res.status(404).json({ error: "Incorrect username or Gmail." });
      return;
    }
    res.json({ email: data.email as string });
  } catch {
    res.status(500).json({ error: "Unable to complete the request. Please try again." });
  }
};
