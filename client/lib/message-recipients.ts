/**
 * Recipient UUID resolution for remote Inbox sends.
 *
 * - Never invents a UUID and never returns a fake local ID
 *   (`admin:…` / `instructor:…`) for a Supabase insert.
 * - If the directory ID already IS a UUID (e.g. replying to a remote
 *   message whose senderId came from `public.messages.sender_id`), it is
 *   returned directly with no database query.
 * - Otherwise the recipient is looked up in `public.profiles.id` by email
 *   hint and/or full name using ONLY RLS-governed SELECTs (no service role,
 *   no secrets). Zero or ambiguous matches throw RecipientResolutionError
 *   with a user-friendly message; callers must stop the remote insert.
 * - Nothing here runs on import and nothing writes: pure resolution only.
 */

import type { DirectoryUser } from "./communications";

export class RecipientResolutionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RecipientResolutionError";
  }
}

/** Minimal profile row needed to resolve a recipient. */
export type ProfileDirectoryRow = {
  id: string;
  full_name: string | null;
  email: string | null;
  username: string | null;
};

/** Injectable lookup so tests never touch the network. */
export type RecipientLookupDeps = {
  findByEmail(email: string): Promise<{ rows: ProfileDirectoryRow[]; error: string | null }>;
  findByFullName(name: string): Promise<{ rows: ProfileDirectoryRow[]; error: string | null }>;
};

/** Minimal live-client shape for the profiles lookup below. */
export type LiveProfileClient = {
  from(table: "profiles"): {
    select(columns: string): {
      ilike(column: string, pattern: string): {
        limit(n: number): PromiseLike<{
          data: ProfileDirectoryRow[] | null;
          error: { message?: string } | null;
        }>;
      };
    };
  };
};

const PROFILE_COLUMNS = "id,full_name,email,username";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** True for real Supabase UUIDs; false for local `admin:…` / `instructor:…` IDs. */
export function isUuid(value: string | null | undefined): boolean {
  return UUID_RE.test((value || "").trim());
}

/** Extract an email hint from a local admin ID (`admin:someone@x.y`). */
export function extractEmailHint(recipient: DirectoryUser): string | null {
  const id = (recipient?.id || "").trim();
  const afterColon = id.includes(":") ? id.slice(id.indexOf(":") + 1).trim() : "";
  if (afterColon && afterColon.includes("@")) return afterColon;
  return null;
}

function sameEmail(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

function sameName(a: string | null, b: string): boolean {
  return (a || "").trim().toLowerCase() === b.trim().toLowerCase();
}

/**
 * Wire injectable lookup deps to a real Supabase client. Contains the ONLY
 * profiles queries for recipient resolution. RLS-governed: when policies
 * hide other users, queries return zero rows and callers treat that as
 * unresolved (never falling back to a fake ID).
 */
export function createLiveRecipientLookup(client: LiveProfileClient): RecipientLookupDeps {
  return {
    async findByEmail(email: string) {
      try {
        const clean = (email || "").trim();
        if (!clean) return { rows: [], error: "Missing email for lookup." };
        const { data, error } = await client
          .from("profiles")
          .select(PROFILE_COLUMNS)
          .ilike("email", clean)
          .limit(5);
        if (error) return { rows: [], error: error.message || "Couldn't look up the recipient." };
        return { rows: Array.isArray(data) ? data : [], error: null };
      } catch {
        return { rows: [], error: "Couldn't look up the recipient." };
      }
    },
    async findByFullName(name: string) {
      try {
        const clean = (name || "").trim();
        if (!clean) return { rows: [], error: "Missing name for lookup." };
        const { data, error } = await client
          .from("profiles")
          .select(PROFILE_COLUMNS)
          .ilike("full_name", clean)
          .limit(5);
        if (error) return { rows: [], error: error.message || "Couldn't look up the recipient." };
        return { rows: Array.isArray(data) ? data : [], error: null };
      } catch {
        return { rows: [], error: "Couldn't look up the recipient." };
      }
    },
  };
}

/**
 * Resolve a directory user to a real `public.profiles.id` UUID.
 * Throws RecipientResolutionError when the recipient has no single online
 * account or when the lookup itself fails. Never returns a fake ID.
 */
export async function resolveRecipientUuid(
  recipient: DirectoryUser,
  lookup: RecipientLookupDeps,
): Promise<string> {
  const rawId = (recipient?.id || "").trim();
  if (!rawId) {
    throw new RecipientResolutionError("Select a recipient.");
  }
  // Reply case: the ID already came from a remote row (real UUID).
  if (isUuid(rawId)) return rawId;

  const displayName = (recipient?.name || "").trim();
  if (!displayName) {
    throw new RecipientResolutionError("Select a recipient.");
  }

  // Prefer an email hint when the local ID carries one (admin accounts).
  const emailHint = extractEmailHint(recipient);
  if (emailHint) {
    const { rows, error } = await lookup.findByEmail(emailHint);
    if (error) {
      throw new RecipientResolutionError("Couldn't look up the recipient online. Check your connection and try again.");
    }
    const exact = rows.filter((r) => r.email && sameEmail(r.email, emailHint) && isUuid(r.id));
    if (exact.length === 1) return exact[0].id.trim();
    if (exact.length > 1) {
      throw new RecipientResolutionError(
        "Multiple online accounts match this recipient. Message not sent to Supabase.",
      );
    }
    // No email match: fall through to name lookup before giving up.
  }

  const { rows, error } = await lookup.findByFullName(displayName);
  if (error) {
    throw new RecipientResolutionError("Couldn't look up the recipient online. Check your connection and try again.");
  }
  const exact = rows.filter((r) => sameName(r.full_name, displayName) && isUuid(r.id));
  if (exact.length === 1) return exact[0].id.trim();
  if (exact.length > 1) {
    throw new RecipientResolutionError(
      "Multiple online accounts match this recipient. Message not sent to Supabase.",
    );
  }
  throw new RecipientResolutionError(
    "Recipient doesn't have an online account yet. Message not sent to Supabase.",
  );
}
