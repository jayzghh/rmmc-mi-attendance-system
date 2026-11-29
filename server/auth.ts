import type { RequestHandler } from "express";

// Server-side authentication/authorization for protected API routes.
//
// Design rules (Stage 2):
// - Every protected request's bearer access token is verified server-side via
//   Supabase Auth (`auth.getUser(token)`). A decoded-but-unverified JWT, a
//   client-sent role, or a request body identity is NEVER trusted.
// - Admin authorization reads ONLY the server-set `app_metadata.role` claim
//   from the verified user. `profiles.role` and `user_metadata.role` are
//   never used as admin proof (both are client-writable).
// - The Supabase service-role key is NOT used here and must stay out of this
//   file; token verification uses the publishable/anon key only.
// - Failure responses are generic: no tokens, keys, or internal errors leak.

export interface VerifiedAuthUser {
  id: string;
  email?: string | null;
  app_metadata: Record<string, unknown>;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      authUser?: VerifiedAuthUser;
    }
  }
}

/** Extract a bearer token from an Authorization header. Null when absent/malformed. */
export function extractBearerToken(authorizationHeader: string | undefined): string | null {
  if (!authorizationHeader) return null;
  const match = authorizationHeader.match(/^Bearer\s+(.+)$/i);
  const token = match ? match[1].trim() : "";
  return token ? token : null;
}

/** Trusted admin check: exact `app_metadata.role === "admin"` on a verified user. */
export function isAdminClaim(
  user: { app_metadata?: Record<string, unknown> | null } | null | undefined,
): boolean {
  return user?.app_metadata?.role === "admin";
}

export type TokenVerifier = (token: string) => Promise<VerifiedAuthUser | null>;

let cachedClient: { url: string; key: string; client: any } | null = null;

/**
 * Verify a Supabase access token against the Supabase Auth API.
 * Returns the verified user, or null when unconfigured/invalid/expired.
 * Server key names preferred; existing VITE_* fallbacks retained so no new
 * client-exposed variables are required. Never throws.
 */
export async function verifyAccessToken(token: string): Promise<VerifiedAuthUser | null> {
  const supabaseUrl = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL ?? "";
  const anonKey =
    process.env.SUPABASE_ANON_KEY ??
    process.env.SUPABASE_PUBLISHABLE_KEY ??
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY ??
    "";
  if (!supabaseUrl || !anonKey || !token) return null;
  try {
    if (!cachedClient || cachedClient.url !== supabaseUrl || cachedClient.key !== anonKey) {
      const { createClient } = await import("@supabase/supabase-js");
      cachedClient = {
        url: supabaseUrl,
        key: anonKey,
        client: createClient(supabaseUrl, anonKey, {
          auth: { autoRefreshToken: false, persistSession: false },
        }),
      };
    }
    const { data, error } = await cachedClient.client.auth.getUser(token);
    if (error || !data?.user) return null;
    const u = data.user as { id?: unknown; email?: unknown; app_metadata?: unknown };
    if (!u || typeof u.id !== "string" || !u.id) return null;
    return {
      id: u.id,
      email: typeof u.email === "string" ? u.email : null,
      app_metadata:
        u.app_metadata && typeof u.app_metadata === "object"
          ? (u.app_metadata as Record<string, unknown>)
          : {},
    };
  } catch {
    return null;
  }
}

/**
 * Build the middleware pair around an injectable verifier (production passes
 * verifyAccessToken; tests pass a stub, so no Supabase mock is needed).
 */
export function createAuthMiddleware(verify: TokenVerifier): {
  requireAuth: RequestHandler;
  requireAdmin: RequestHandler;
} {
  const requireAuth: RequestHandler = async (req, res, next) => {
    const token = extractBearerToken(req.headers.authorization);
    if (!token) {
      res.status(401).json({ message: "Authentication required." });
      return;
    }
    const user = await verify(token);
    if (!user) {
      res.status(401).json({ message: "Invalid or expired session. Please sign in again." });
      return;
    }
    req.authUser = user;
    next();
  };

  const requireAdmin: RequestHandler = async (req, res, next) => {
    const token = extractBearerToken(req.headers.authorization);
    if (!token) {
      res.status(401).json({ message: "Authentication required." });
      return;
    }
    const user = await verify(token);
    if (!user) {
      res.status(401).json({ message: "Invalid or expired session. Please sign in again." });
      return;
    }
    if (!isAdminClaim(user)) {
      res.status(403).json({ message: "Administrator access required." });
      return;
    }
    req.authUser = user;
    next();
  };

  return { requireAuth, requireAdmin };
}

export const { requireAuth, requireAdmin } = createAuthMiddleware(verifyAccessToken);
