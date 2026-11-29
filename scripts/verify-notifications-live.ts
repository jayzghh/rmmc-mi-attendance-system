// Manual live integration test for public.notifications (owner-run ONLY).
//
// Run EXPLICITLY, after the RLS migration
// (database/supabase-notifications-rls-migration.sql) and the DELETE revoke
// correction have been applied and verified. NEVER runs in `pnpm test` or
// `pnpm build` (it is not a *.test.ts file and imports nothing from the app).
//
// Usage (PowerShell, session-only values -- never commit them):
//   $env:TEST_NOTIF_EMAIL_A = "testuserA@example.com"
//   $env:TEST_NOTIF_PASSWORD_A = "..."   # session only, cleared afterwards
//   # Optional second account for cross-user isolation checks:
//   $env:TEST_NOTIF_EMAIL_B = "testuserB@example.com"
//   $env:TEST_NOTIF_PASSWORD_B = "..."
//   pnpm tsx scripts/verify-notifications-live.ts
//   Remove-Item Env:\TEST_NOTIF_PASSWORD_A [, Env:\TEST_NOTIF_PASSWORD_B, ...]
//
// Safety properties:
// - Uses the app's anon/publishable key ONLY (same as client/lib/supabase.ts).
//   The service-role key is never read, never used, never printed.
// - Signs in with NORMAL test-account passwords (password grant, like the app).
//   Credentials are read from process.env and NEVER printed (not even lengths).
// - Creates clearly-marked `[LIVE-TEST ...]` rows, verifies RLS behavior, and
//   reports exact owner-cleanup SQL. Authenticated clients CANNOT delete
//   (no DELETE policy/grant by design), so cleanup runs separately in the
//   Supabase SQL editor as table owner (bypasses RLS, like any owner action).
// - Never touches other tables, other users' rows, localStorage, or UI code.
// - Prints only booleans, counts, safe PostgREST error messages, and the IDs
//   of rows THIS run created (needed for cleanup). No emails, passwords,
//   tokens, or message contents are printed.
import "dotenv/config";
import { createClient } from "@supabase/supabase-js";

type Check = { name: string; status: "passed" | "failed" | "skipped"; detail: string };

const MARKER_PREFIX = "[LIVE-TEST";

function maskRunStamp(): string {
  return new Date().toISOString();
}

async function main() {
  const checks: Check[] = [];
  const createdIds: string[] = [];
  const pass = (name: string, detail = "") => checks.push({ name, status: "passed", detail });
  const fail = (name: string, detail = "") => checks.push({ name, status: "failed", detail });
  const skip = (name: string, detail = "") => checks.push({ name, status: "skipped", detail });

  const url = process.env.VITE_SUPABASE_URL ?? process.env.SUPABASE_URL ?? "";
  const anonKey =
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY ??
    process.env.SUPABASE_ANON_KEY ??
    process.env.SUPABASE_PUBLISHABLE_KEY ??
    "";
  console.log(JSON.stringify({ urlConfigured: url.length > 0, anonKeyConfigured: anonKey.length > 0 }));
  if (!url || !anonKey) {
    console.error("Missing Supabase URL/anon key in .env. Aborting before any live check.");
    process.exitCode = 2;
    return;
  }

  const emailA = process.env.TEST_NOTIF_EMAIL_A ?? "";
  const passwordA = process.env.TEST_NOTIF_PASSWORD_A ?? "";
  const emailB = process.env.TEST_NOTIF_EMAIL_B ?? "";
  const passwordB = process.env.TEST_NOTIF_PASSWORD_B ?? "";
  const hasA = emailA.length > 0 && passwordA.length > 0;
  const hasB = emailB.length > 0 && passwordB.length > 0;
  console.log(JSON.stringify({ accountAProvided: hasA, accountBProvided: hasB }));
  if (!hasA) {
    console.error(
      "Set TEST_NOTIF_EMAIL_A / TEST_NOTIF_PASSWORD_A (session-only env vars) for an existing test account, then re-run. No live checks executed.",
    );
    process.exitCode = 2;
    return;
  }

  const stamp = maskRunStamp();
  const markerTitleA = `${MARKER_PREFIX} ${stamp}] RLS check A`;
  const markerTitleB = `${MARKER_PREFIX} ${stamp}] RLS check B`;
  const markerMessage = "Temporary RLS verification row. Safe to delete via owner SQL cleanup below.";

  const newClient = () =>
    createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const clientA = newClient();
  const clientB = newClient();
  const clientAnon = newClient();

  const signOutQuiet = async (label: string) => {
    try {
      const client = label === "A" ? clientA : clientB;
      await client.auth.signOut();
    } catch {
      /* best effort only */
    }
  };

  try {
    // --- Account A: sign in + own-row read/insert/update ---
    const signInA = await clientA.auth.signInWithPassword({ email: emailA, password: passwordA });
    if (signInA.error || !signInA.data?.user?.id) {
      fail("A signs in with password", signInA.error?.message ?? "no user returned");
      console.log(JSON.stringify({ checks }, null, 2));
      process.exitCode = 1;
      return;
    }
    const userIdA = signInA.data.user.id;
    pass("A signs in with password");

    const readOwn = await clientA
      .from("notifications")
      .select("id,user_id,title,message,type,is_read,created_at")
      .eq("user_id", userIdA);
    if (readOwn.error) {
      fail("A reads own notifications", readOwn.error.message);
    } else {
      pass("A reads own notifications", `rowCount=${Array.isArray(readOwn.data) ? readOwn.data.length : 0}`);
    }

    const insertA = await clientA
      .from("notifications")
      .insert({ user_id: userIdA, title: markerTitleA, message: markerMessage, type: "message", is_read: false })
      .select("id,user_id,is_read,created_at")
      .single();
    if (insertA.error || !insertA.data?.id) {
      fail("A inserts with own user_id", insertA.error?.message ?? "no row returned");
    } else {
      createdIds.push(String(insertA.data.id));
      pass("A inserts with own user_id");
    }

    const markerIdA = createdIds.length > 0 ? createdIds[0] : null;
    if (markerIdA) {
      const reselect = await clientA
        .from("notifications")
        .select("id,is_read")
        .eq("user_id", userIdA);
      const found = Array.isArray(reselect.data)
        ? reselect.data.some((row) => String(row.id) === markerIdA)
        : false;
      if (!reselect.error && found) {
        pass("A re-reads own marker row");
      } else {
        fail("A re-reads own marker row", reselect.error?.message ?? "marker not found");
      }

      const updateOwn = await clientA
        .from("notifications")
        .update({ is_read: true })
        .eq("id", markerIdA);
      if (updateOwn.error) {
        fail("A updates is_read on own row", updateOwn.error.message);
      } else {
        const verify = await clientA.from("notifications").select("id,is_read").eq("id", markerIdA);
        const row = Array.isArray(verify.data) ? verify.data.find((r) => String(r.id) === markerIdA) : undefined;
        if (!verify.error && row?.is_read === true) {
          pass("A updates is_read on own row (verified true)");
        } else {
          fail("A updates is_read on own row (verified true)", verify.error?.message ?? "is_read not true");
        }
      }
    } else {
      skip("A re-reads own marker row", "insert produced no row id");
      skip("A updates is_read on own row (verified true)", "insert produced no row id");
    }

    // --- Cross-user isolation (requires account B) ---
    if (hasB) {
      const signInB = await clientB.auth.signInWithPassword({ email: emailB, password: passwordB });
      if (signInB.error || !signInB.data?.user?.id) {
        fail("B signs in with password", signInB.error?.message ?? "no user returned");
      } else {
        const userIdB = signInB.data.user.id;
        pass("B signs in with password");

        const insertB = await clientB
          .from("notifications")
          .insert({ user_id: userIdB, title: markerTitleB, message: markerMessage, type: "message", is_read: false })
          .select("id")
          .single();
        let markerIdB: string | null = null;
        if (insertB.error || !insertB.data?.id) {
          fail("B inserts with own user_id", insertB.error?.message ?? "no row returned");
        } else {
          markerIdB = String(insertB.data.id);
          createdIds.push(markerIdB);
          pass("B inserts with own user_id");
        }

        if (markerIdB) {
          const crossRead = await clientA.from("notifications").select("id").eq("user_id", userIdB);
          const leaked = Array.isArray(crossRead.data)
            ? crossRead.data.some((row) => String(row.id) === markerIdB)
            : false;
          if (!crossRead.error && !leaked) {
            pass("A cannot read B's notification (0 leaked rows)");
          } else {
            fail("A cannot read B's notification (0 leaked rows)", crossRead.error?.message ?? "leak detected");
          }
        } else {
          skip("A cannot read B's notification (0 leaked rows)", "B marker missing");
        }

        const crossInsert = await clientA
          .from("notifications")
          .insert({ user_id: userIdB, title: markerTitleA, message: markerMessage, type: "message", is_read: false })
          .select("id")
          .single();
        if (crossInsert.error) {
          pass("A cannot insert with B's user_id (denied)", crossInsert.error.message);
        } else {
          const leakedId = crossInsert.data?.id ? String(crossInsert.data.id) : null;
          if (leakedId) createdIds.push(leakedId);
          fail("A cannot insert with B's user_id (denied)", "insert unexpectedly succeeded");
        }
      }
    } else {
      skip("B signs in with password", "TEST_NOTIF_EMAIL_B/PASSWORD_B not provided");
      skip("B inserts with own user_id", "account B unavailable");
      skip("A cannot read B's notification (0 leaked rows)", "account B unavailable");
      skip("A cannot insert with B's user_id (denied)", "account B unavailable");
    }

    // --- Authenticated DELETE must be denied (no policy/grant by design) ---
    if (markerIdA) {
      const deleteAttempt = await clientA.from("notifications").delete().eq("id", markerIdA);
      if (deleteAttempt.error) {
        pass("A cannot DELETE own row (denied, no policy)", deleteAttempt.error.message);
      } else {
        fail("A cannot DELETE own row (denied, no policy)", "delete unexpectedly succeeded");
      }
    } else {
      skip("A cannot DELETE own row (denied, no policy)", "no marker row to target");
    }

    // --- Unauthenticated requests must be denied ---
    const unauthSelect = await clientAnon.from("notifications").select("id").limit(1);
    if (unauthSelect.error) {
      pass("unauthenticated SELECT denied", unauthSelect.error.message);
    } else {
      fail("unauthenticated SELECT denied", "select unexpectedly succeeded");
    }
    const unauthInsert = await clientAnon
      .from("notifications")
      .insert({ user_id: userIdA, title: markerTitleA, message: markerMessage, type: "message", is_read: false })
      .select("id")
      .single();
    if (unauthInsert.error) {
      pass("unauthenticated INSERT denied", unauthInsert.error.message);
    } else {
      const leakedId = unauthInsert.data?.id ? String(unauthInsert.data.id) : null;
      if (leakedId) createdIds.push(leakedId);
      fail("unauthenticated INSERT denied", "insert unexpectedly succeeded");
    }
  } finally {
    await signOutQuiet("A");
    if (hasB) await signOutQuiet("B");
  }

  const failed = checks.filter((c) => c.status === "failed");
  const skipped = checks.filter((c) => c.status === "skipped");
  console.log(JSON.stringify({ checks, createdRowIds: createdIds }, null, 2));

  // Owner cleanup: authenticated clients cannot DELETE (by design), so the
  // owner removes ONLY this run's marker rows in the SQL editor. Preview first.
  if (createdIds.length > 0) {
    const idList = createdIds.map((id) => `'${id}'`).join(", ");
    console.log("--- OWNER CLEANUP (Supabase SQL editor, preview first) ---");
    console.log(
      `select id, user_id, title, created_at from public.notifications where id in (${idList}) and title like '${MARKER_PREFIX} %';`,
    );
    console.log(
      `delete from public.notifications where id in (${idList}) and title like '${MARKER_PREFIX} %';`,
    );
  } else {
    console.log("No marker rows were created; no cleanup needed.");
  }
  console.log(JSON.stringify({ failedCount: failed.length, skippedCount: skipped.length }));
  process.exitCode = failed.length > 0 ? 1 : 0;
}

await main();
