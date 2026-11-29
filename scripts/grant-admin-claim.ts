// One-time owner-run admin-claim grant script (NOT deployed, NOT an endpoint).
// Run locally by the project owner ONLY, after identifying the intended admin's
// Supabase Auth UID via Dashboard -> Authentication -> Users (search the email).
//
// Usage:
//   pnpm tsx scripts/grant-admin-claim.ts <auth-user-uuid>            # dry run: shows current claim state, changes nothing
//   pnpm tsx scripts/grant-admin-claim.ts <auth-user-uuid> --apply    # performs the grant, then verifies
//
// Safety properties:
// - Promotes exactly ONE explicitly passed UUID. Never scans `profiles` and
//   never bulk-promotes `profiles.role = 'admin'` rows.
// - Merges `app_metadata` (preserves existing keys); only sets role = 'admin'.
// - Credentials only from server env: SUPABASE_URL (or VITE_SUPABASE_URL) and
//   SUPABASE_SERVICE_ROLE_KEY. Never prints secret values (lengths/booleans only).
// - Verifies by reading the user back and exits non-zero unless role === 'admin'.
// - After success, the user must sign out and back in so the fresh JWT carries
//   the claim; the app's onAuthStateChange listener picks it up automatically.
import { config as loadEnv } from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";

// Load the project-root .env relative to this script (not the shell's working
// directory), so `pnpm tsx scripts/grant-admin-claim.ts` works from anywhere.
const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
loadEnv({ path: path.join(projectRoot, ".env") });

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function main() {
  const uuid = (process.argv[2] ?? "").trim();
  const apply = process.argv.includes("--apply");

  if (!UUID_RE.test(uuid)) {
    console.error("Usage: pnpm tsx scripts/grant-admin-claim.ts <auth-user-uuid> [--apply]");
    console.error("Pass the exact Supabase Auth UID (UUID format). Without --apply this is a dry run.");
    process.exitCode = 2;
    return;
  }

  const url = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL ?? "";
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  if (!url || !serviceRoleKey) {
    const missing = [
      !url ? "SUPABASE_URL (or the existing VITE_SUPABASE_URL)" : null,
      !serviceRoleKey ? "SUPABASE_SERVICE_ROLE_KEY" : null,
    ].filter(Boolean);
    console.error(
      `Missing server env: ${missing.join(", ")}. ` +
        "To fix: open the Supabase Dashboard -> Project Settings -> API, copy the " +
        "`service_role` key, and add it as its own line in the project-root `.env` file: " +
        "SUPABASE_SERVICE_ROLE_KEY=<paste-key-here>. Keep it server-side only: never " +
        "rename it with a VITE_ prefix, never put it in frontend or mobile code, and " +
        "never commit the .env file. Values are never printed; only load status is shown below.",
    );
    console.log(JSON.stringify({ urlLoaded: url.length > 0, serviceKeyLoaded: serviceRoleKey.length > 0 }));
    process.exitCode = 2;
    return;
  }

  const admin = createClient(url, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { data: existing, error: lookupError } = await admin.auth.admin.getUserById(uuid);
  if (lookupError || !existing?.user) {
    console.error("Could not find that auth user. Double-check the UID from Dashboard -> Authentication -> Users.");
    console.log(JSON.stringify({ found: false, message: lookupError?.message ?? "not found" }));
    process.exitCode = 1;
    return;
  }

  const currentMeta = (existing.user.app_metadata ?? {}) as Record<string, unknown>;
  console.log(
    JSON.stringify(
      {
        dryRun: !apply,
        email: existing.user.email ?? null,
        id: existing.user.id,
        currentRole: currentMeta.role ?? null,
        currentMetaKeys: Object.keys(currentMeta),
      },
      null,
      2,
    ),
  );

  if (currentMeta.role === "admin") {
    console.log(JSON.stringify({ alreadyAdmin: true, changed: false }));
    return;
  }

  if (!apply) {
    console.log("Dry run only: re-run with --apply to grant app_metadata.role = 'admin' to this user.");
    return;
  }

  const { data: updated, error: updateError } = await admin.auth.admin.updateUserById(uuid, {
    app_metadata: { ...currentMeta, role: "admin" },
  });
  if (updateError || !updated?.user) {
    console.error("Grant failed. No changes were verified.");
    console.log(JSON.stringify({ granted: false, message: updateError?.message ?? "unknown error" }));
    process.exitCode = 1;
    return;
  }

  const verifiedMeta = (updated.user.app_metadata ?? {}) as Record<string, unknown>;
  if (verifiedMeta.role !== "admin") {
    console.error("Grant could not be verified on read-back. Treat as failed.");
    process.exitCode = 1;
    return;
  }

  console.log(
    JSON.stringify(
      { granted: true, email: updated.user.email ?? null, id: updated.user.id, role: verifiedMeta.role },
      null,
      2,
    ),
  );
  console.log("Done. The user must sign out and back in so the new JWT carries the admin claim.");
}

await main();
