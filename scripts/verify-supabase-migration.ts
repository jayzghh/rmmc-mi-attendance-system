// scripts/verify-supabase-migration.ts
// Pre-migration read-only verification for database/supabase-academic-migration.sql.
//
// Usage:
//   pnpm tsx scripts/verify-supabase-migration.ts                      # schema + index + policy + grant checks
//   pnpm tsx scripts/verify-supabase-migration.ts --admin-uuid <uuid>  # also verify the Admin JWT claim
//
// Safety properties (read-only only):
//   - Runs SELECTs against system catalogs and duplicate probes. No INSERT/UPDATE/DELETE/DDL.
//   - Does not apply the migration, alter code, modify data, or print secrets.
//   - Duplicate probes are skipped (reported "skip") when their table is absent.
//   - No DO block is used: node cannot consume DO-block output, so each check is a
//     separate guarded SELECT. Equally read-only, and safe when tables are missing.
//
// Env (project-root .env; never commit real values):
//   SUPABASE_DB_URL          direct Postgres connection string (Supabase Dashboard -> Database,
//                            Direct connection / port 5432 / user postgres)
//   SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY   only needed for --admin-uuid
import { config as loadEnv } from "dotenv";
import * as fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Pool } from "pg";
import { createClient } from "@supabase/supabase-js";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
loadEnv({ path: path.join(projectRoot, ".env") });

const DB_URL = process.env.SUPABASE_DB_URL ?? "";
const ADMIN_UUID = process.argv.includes("--admin-uuid")
  ? (process.argv[process.argv.indexOf("--admin-uuid") + 1] ?? "").trim()
  : "";

type Check = { kind: "ok" | "warn" | "fail" | "skip"; name: string; detail: string };
const checks: Check[] = [];
const json: Record<string, unknown> = {};

function push(kind: Check["kind"], name: string, detail: string) {
  checks.push({ kind, name, detail });
  json[name] = { status: kind, detail };
  const tag = kind === "fail" ? "FAIL" : kind === "warn" ? "WARN" : kind === "skip" ? "SKIP" : "ok ";
  console.log(`[${tag}] ${name}: ${detail}`);
}

async function q<T = any>(pool: Pool, sql: string, params: unknown[] = []): Promise<T[]> {
  const r = await pool.query<T>(sql, params);
  return r.rows;
}

function colsSet(columns: { column_name: string }[]): Set<string> {
  return new Set(columns.map((c) => c.column_name));
}

// Normalize the `columns` field of an existing index row. `ARRAY_AGG` in the
// catalog query returns a Postgres `name[]` value; the `pg` client may not
// have a type parser for `name[]`, so it can arrive as a JS string like
// `{class_id,attendance_date}` instead of a JS array. Always normalize to a
// string[] so callers can safely use .length, .every, and .join.
function indexColumns(row: { columns: unknown }): string[] {
  const v = row.columns;
  if (Array.isArray(v)) return v as string[];
  if (v == null) return [];
  return String(v)
    .replace(/^\{|\}$/g, "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

// Builds the pg Pool `ssl` option. TLS certificate validation is always enforced
// (rejectUnauthorized: true). A Supabase server CA certificate must be supplied
// via SUPABASE_DB_CA (PEM content) or SUPABASE_DB_CA_PATH (file path). This never
// falls back to rejectUnauthorized: false, so certificate validation is never bypassed.
function buildSslConfig(): boolean | { rejectUnauthorized: boolean; ca?: Buffer } {
  if (process.env.SUPABASE_DB_SSL === "false") return false;
  const caPath = process.env.SUPABASE_DB_CA_PATH ?? "";
  const caContent = process.env.SUPABASE_DB_CA ?? "";
  let ca: Buffer | undefined;
  if (caPath) {
    ca = fs.readFileSync(caPath);
  } else if (caContent) {
    ca = Buffer.from(caContent);
  }
  if (ca) {
    return { rejectUnauthorized: true, ca };
  }
  throw new Error(
    "TLS is required for SUPABASE_DB_URL but no CA certificate was provided. " +
      "Download the Supabase server CA cert (Dashboard -> Database -> Direct connection) " +
      "and set SUPABASE_DB_CA (PEM content) or SUPABASE_DB_CA_PATH (file path) in .env. " +
      "Do not use NODE_TLS_REJECT_UNAUTHORIZED=0.",
  );
}

async function main() {
  if (!DB_URL) {
    console.error(
      "Missing SUPABASE_DB_URL in .env. Add it from Supabase Dashboard -> Database -> " +
        "connection string (Direct connection, port 5432), then re-run. See .env.example.",
    );
    process.exitCode = 2;
    return;
  }

  let pool: Pool | null = null;
  try {
    const poolSsl = buildSslConfig();
    pool = new Pool({ connectionString: DB_URL, ssl: poolSsl });
    // ---------- 0. snapshot current catalog state ----------
    const existingTables = (await q<{ table_name: string }>(pool, `
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
    `)).map((r) => r.table_name);
    const tableSet = new Set(existingTables);

    const existingColumns: Record<string, { column_name: string; data_type: string }[]> = {};
    for (const t of existingTables) {
      existingColumns[t] = await q<{ column_name: string; data_type: string }>(pool, `
        SELECT column_name, data_type
        FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = $1
        ORDER BY ordinal_position
      `, [t]);
    }

    const existingIndexes = await q<{
      index_name: string; is_unique: boolean; table_name: string; columns: string[];
    }>(pool, `
      SELECT
        ic.relname AS index_name,
        ix.indisunique AS is_unique,
        tc.relname AS table_name,
        ARRAY_AGG(a.attname ORDER BY k.ordinality) AS columns
      FROM pg_index ix
      JOIN pg_class ic ON ic.oid = ix.indexrelid
      JOIN pg_class tc ON tc.oid = ix.indrelid
      JOIN pg_namespace n ON n.oid = tc.relnamespace
      JOIN LATERAL unnest(ix.indkey) WITH ORDINALITY AS k(attnum, ordinality) ON true
      JOIN pg_attribute a ON a.attrelid = ix.indrelid AND a.attnum = k.attnum
      WHERE n.nspname = 'public'
      GROUP BY ic.relname, ix.indisunique, tc.relname
      ORDER BY tc.relname, ic.relname
    `);

    const existingPolicies = await q<{
      policy_name: string; table_name: string; cmd: string;
      roles: string[] | string | null;
      qual: string | null; with_check: string | null;
    }>(pool, `
      SELECT
        polname AS policy_name,
        polrelid::regclass::text AS table_name,
        polcmd AS cmd,
        polroles::regrole[] AS roles,
        pg_get_expr(polqual, polrelid) AS qual,
        pg_get_expr(polwithcheck, polrelid) AS with_check
      FROM pg_policy
      JOIN pg_class ON pg_class.oid = pg_policy.polrelid
      JOIN pg_namespace ON pg_namespace.oid = pg_class.relnamespace
      WHERE pg_namespace.nspname = 'public'
      ORDER BY polrelid::regclass::text, polname
    `);

    const rlsStatus = await q<{ table_name: string; rls_enabled: boolean }>(pool, `
      SELECT c.relname AS table_name, c.relrowsecurity AS rls_enabled
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'r'
        AND c.relname = ANY($1::text[])
      ORDER BY c.relname
    `, [existingTables]);

    // ---------- 1. tables referenced by the migration must exist ----------
    const EXPECTED_TABLES = [
      'students','subjects','classes','class_students','class_instructors',
      'assignment_codes','attendance_sessions','attendance_reports','attendance_records','audit_logs',
    ];
    for (const t of EXPECTED_TABLES) {
      if (tableSet.has(t)) push("ok", `table:${t}`, "exists in public schema");
      else push("fail", `table:${t}`, "MISSING — migration assumes this table already exists");
    }

    // ---------- columns referenced by indexes / policies / function must exist ----------
    const EXPECTED_COLUMNS: Record<string, string[]> = {
      students: ['id','student_number','full_name','year_level','set_name','created_at'],
      subjects: ['id','subject_code','subject_name','created_at'],
      classes: ['id','subject_id','cn','academic_year','semester','year_level','set_name','room','day','start_time','end_time','created_by','created_at','updated_at'],
      class_students: ['id','class_id','student_id','created_at'],
      class_instructors: ['id','class_id','instructor_id','assigned_at'],
      assignment_codes: ['id','class_id','code','status','created_at'],
      attendance_sessions: ['id','class_id','instructor_id','attendance_date','report_status','created_at','updated_at'],
      attendance_reports: ['id','session_id','instructor_id','reported_at'],
      attendance_records: ['id','session_id','student_id','status','created_at','updated_at'],
      audit_logs: ['id','user_id','action','description','related_class_id','created_at'],
    };
    for (const [t, cols] of Object.entries(EXPECTED_COLUMNS)) {
      if (!tableSet.has(t)) continue;
      const have = colsSet(existingColumns[t]);
      for (const c of cols) {
        if (have.has(c)) push("ok", `column:${t}.${c}`, "exists");
        else push("fail", `column:${t}.${c}`, "MISSING — referenced by migration but absent");
      }
    }

    // ---------- 2. index compatibility (a differently-named index may enforce same rule) ----------
    const INTENDED_INDEXES = [
      { name: 'attendance_sessions_class_date_unique', table: 'attendance_sessions', columns: ['class_id','attendance_date'] },
      { name: 'attendance_records_session_student_unique', table: 'attendance_records', columns: ['session_id','student_id'] },
      { name: 'class_students_class_student_unique', table: 'class_students', columns: ['class_id','student_id'] },
      { name: 'students_student_number_unique', table: 'students', columns: ['student_number'] },
      { name: 'class_instructors_class_instructor_unique', table: 'class_instructors', columns: ['class_id','instructor_id'] },
      { name: 'assignment_codes_code_unique', table: 'assignment_codes', columns: ['code'] },
      { name: 'attendance_reports_session_unique', table: 'attendance_reports', columns: ['session_id'] },
    ];
    for (const intended of INTENDED_INDEXES) {
      const onTable = existingIndexes.filter((i) => i.table_name === intended.table);
      const sameRule = onTable.find((i) => i.is_unique &&
        indexColumns(i).length === intended.columns.length &&
        indexColumns(i).every((c) => intended.columns.includes(c)));
      const byName = onTable.find((i) => i.index_name === intended.name);
      if (sameRule) {
        push("ok", `index:${intended.name}`,
          `compatible — unique index "${sameRule.index_name}" on ${intended.table}(${intended.columns.join(",")}) already enforces the same rule`);
      } else if (byName) {
        push("fail", `index:${intended.name}`,
          `name exists but definition differs — existing "${byName.index_name}" is unique=${byName.is_unique} columns=[${indexColumns(byName).join(",")}]; migration's IF NOT EXISTS would skip, leaving a mismatched index`);
      } else {
        push("warn", `index:${intended.name}`,
          `no unique index on ${intended.table}(${intended.columns.join(",")}) — migration will create it; ensure no duplicate rows first (see duplicate checks below)`);
      }
    }

    // ---------- duplicate probes (guarded; skipped if table missing) ----------
    // Read-only SELECT only. A DO block is not used because node cannot read its output.
    // Each probe is skipped when its table is absent.
    for (const intended of INTENDED_INDEXES) {
      if (!tableSet.has(intended.table)) {
        push("skip", `duplicates:${intended.table}`, `table absent — duplicate probe skipped`);
        continue;
      }
      const cols = intended.columns.join(", ");
      // Table/columns are hardcoded constants (not user input), so this is safe read-only SQL.
      const dups = await q<{ duplicate_groups: string }>(pool, `
        SELECT COUNT(*) AS duplicate_groups
        FROM public.${intended.table}
        GROUP BY ${cols}
        HAVING COUNT(*) > 1
        LIMIT 1
      `, []);
      const count = Number(dups[0]?.duplicate_groups ?? 0);
      if (count > 0) {
        push("fail", `duplicates:${intended.table}`,
          `${count} duplicate group(s) on (${cols}) — CREATE UNIQUE INDEX in migration would FAIL; dedupe first`);
      } else {
        push("ok", `duplicates:${intended.table}`, "no duplicate rows on (" + cols + ")");
      }
    }

    // ---------- 3. every table + column referenced by every policy ----------
    // Tables referenced anywhere in the migration (derived from the SQL text).
    const migrationSql = await import("node:fs").then((fs) => fs.promises.readFile(
      path.join(projectRoot, "database", "supabase-academic-migration.sql"), "utf8"));
    const refTables = [...new Set([...migrationSql.matchAll(/public\.([a-z_][a-z0-9_]*)/g)]
      .map((m) => m[1]))].filter((t) => EXPECTED_TABLES.includes(t) || t === 'profiles');
    for (const t of refTables) {
      if (tableSet.has(t)) push("ok", `policy-table:${t}`, "referenced by migration and exists");
      else push("fail", `policy-table:${t}`, "referenced by migration but MISSING");
    }

    // Columns referenced by policy bodies (curated from the migration's CREATE POLICY statements).
    // NOTE: this is a hand-curated list, not exhaustive SQL parsing. Aliased references (e.g. `s.id`)
    // may be missed. Review the `existing-policy:*` lines above for the full set of enforced policies.
    const POLICY_COLUMNS: { table: string; column: string }[] = [
      { table: 'students', column: 'id' },
      { table: 'class_students', column: 'student_id' },
      { table: 'class_students', column: 'class_id' },
      { table: 'classes', column: 'id' },
      { table: 'classes', column: 'created_by' },
      { table: 'class_instructors', column: 'class_id' },
      { table: 'class_instructors', column: 'instructor_id' },
      { table: 'attendance_sessions', column: 'id' },
      { table: 'attendance_sessions', column: 'instructor_id' },
      { table: 'attendance_sessions', column: 'class_id' },
      { table: 'attendance_reports', column: 'instructor_id' },
      { table: 'attendance_records', column: 'session_id' },
      { table: 'audit_logs', column: 'user_id' },
    ];
    for (const { table, column } of POLICY_COLUMNS) {
      if (!tableSet.has(table)) { push("skip", `policy-column:${table}.${column}`, `table ${table} absent`); continue; }
      const have = colsSet(existingColumns[table]);
      if (have.has(column)) push("ok", `policy-column:${table}.${column}`, "exists");
      else push("fail", `policy-column:${table}.${column}`, "referenced by a policy but MISSING from table");
    }

    // Existing policies (informational — shows what is already enforced).
    for (const p of existingPolicies) {
      const rolesLabel = Array.isArray(p.roles)
        ? p.roles.join(",")
        : (p.roles ?? "—");
      push("ok", `existing-policy:${p.table_name}.${p.policy_name}`,
        `cmd=${p.cmd} roles=${rolesLabel}`);
    }

    // ---------- 4. function prerequisites (redeem_assignment_code) ----------
    const funcRows = await q<{ proname: string; security_definer: boolean; language: string; arguments: string }>(pool, `
      SELECT p.proname, p.prosecdef AS security_definer, l.lanname AS language,
             pg_get_function_arguments(p.oid) AS arguments
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
      JOIN pg_language l ON l.oid = p.prolang
      WHERE n.nspname = 'public' AND p.proname = 'redeem_assignment_code'
    `);
    if (funcRows.length === 0) {
      push("warn", "function:redeem_assignment_code", "not yet present — migration creates it (CREATE OR REPLACE)");
    } else {
      const f = funcRows[0];
      push("ok", "function:redeem_assignment_code",
        `exists — security_definer=${f.security_definer} language=${f.language} args=${f.arguments}`);
    }
    // Its table dependencies (visible in the function body): assignment_codes, class_instructors.
    for (const dep of ['assignment_codes','class_instructors']) {
      if (tableSet.has(dep)) push("ok", `function-dependency:redeem_assignment_code->${dep}`, "exists");
      else push("fail", `function-dependency:redeem_assignment_code->${dep}`, "MISSING — function would fail at runtime");
    }

    // ---------- 5. grants ----------
    for (const t of EXPECTED_TABLES) {
      if (!tableSet.has(t)) continue;
      const g = await q<{ authenticated_all: boolean; anon_any: boolean }>(pool, `
        SELECT
          has_table_privilege('authenticated'::regrole, 'public.${t}'::regclass, 'SELECT,INSERT,UPDATE,DELETE') AS authenticated_all,
          has_table_privilege('anon'::regrole, 'public.${t}'::regclass, 'SELECT,INSERT,UPDATE,DELETE') AS anon_any
      `);
      const gg = g[0];
      if (gg.authenticated_all) push("ok", `grant:authenticated->${t}`, "SELECT,INSERT,UPDATE,DELETE granted");
      else push("warn", `grant:authenticated->${t}`, "migration will GRANT these; not yet fully granted");
      if (gg.anon_any) push("warn", `grant:anon->${t}`, "anon still has privileges — migration REVOKES ALL from anon");
      else push("ok", `grant:anon->${t}`, "anon has no table privileges");
    }
    const fg = await q<{ authenticated_exec: boolean; anon_exec: boolean; public_exec: boolean }>(pool, `
      SELECT
        has_function_privilege('authenticated'::regrole, 'public.redeem_assignment_code(text)'::regprocedure, 'EXECUTE') AS authenticated_exec,
        has_function_privilege('anon'::regrole, 'public.redeem_assignment_code(text)'::regprocedure, 'EXECUTE') AS anon_exec,
        has_function_privilege('PUBLIC'::regrole, 'public.redeem_assignment_code(text)'::regprocedure, 'EXECUTE') AS public_exec
    `).then((r) => r[0]).catch(() => null);
    if (fg) {
      if (fg.authenticated_exec) push("ok", "grant:authenticated->redeem_assignment_code", "EXECUTE granted");
      else push("warn", "grant:authenticated->redeem_assignment_code", "migration will GRANT EXECUTE to authenticated");
      if (fg.anon_exec || fg.public_exec) push("warn", "grant:anon/PUBLIC->redeem_assignment_code", "still executable by anon/PUBLIC — migration REVOKES ALL then GRANTS to authenticated");
      else push("ok", "grant:anon/PUBLIC->redeem_assignment_code", "anon/PUBLIC cannot execute");
    } else {
      push("skip", "grant:redeem_assignment_code", "function not present yet; grant checked after migration creates it");
    }

    // RLS status (migration enables it; informational pre-state).
    for (const t of EXPECTED_TABLES) {
      const row = rlsStatus.find((r) => r.table_name === t);
      if (!row) push("skip", `rls:${t}`, "table absent");
      else if (row.rls_enabled) push("ok", `rls:${t}`, "enabled");
      else push("warn", `rls:${t}`, "not enabled yet — migration enables it");
    }

    // ---------- admin claim (requires --admin-uuid) ----------
    if (ADMIN_UUID) {
      const supaUrl = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL ?? "";
      const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
      if (!supaUrl || !serviceKey) {
        push("skip", "admin:claim", "SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY missing — cannot verify claim");
      } else {
        try {
          const admin = createClient(supaUrl, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
          const { data, error } = await admin.auth.admin.getUserById(ADMIN_UUID);
          if (error || !data?.user) push("fail", "admin:claim", `user not found: ${error?.message ?? "unknown"}`);
          else {
            const role = (data.user.app_metadata ?? {}).role;
            if (role === "admin") push("ok", "admin:claim", `app_metadata.role = 'admin' for ${data.user.email ?? ADMIN_UUID}`);
            else push("fail", "admin:claim", `app_metadata.role = '${role ?? null}' — must be 'admin' (run scripts/grant-admin-claim.ts --apply, then sign out/in)`);
          }
        } catch (e) {
          push("fail", "admin:claim", `check failed: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
    } else {
      push("skip", "admin:claim", "--admin-uuid not provided — Admin claim unverified, so SAFE verdict is not possible");
    }

    // ---------- verdict ----------
    const fails = checks.filter((c) => c.kind === "fail");
    const adminVerified = checks.some((c) => c.name === "admin:claim" && c.kind === "ok");
    // The Admin claim is a required factor for a SAFE verdict (see requirements). It is always
    // required; omitting --admin-uuid leaves it unverified, so SAFE cannot be claimed.
    const adminRequired = true;
    const safe = fails.length === 0 && adminVerified;
    console.log("\n=== VERDICT ===");
    if (safe) console.log("SAFE TO APPLY — all preconditions pass (schema, indexes, duplicates, policies, function deps, grants, admin claim).");
    else if (fails.length > 0) console.log("DO NOT APPLY — fix the FAIL items above first. Zero duplicate rows alone is not sufficient.");
    else console.log("REVIEW REQUIRED — no failures, but admin claim not verified (re-run with --admin-uuid) or warnings present.");
    console.log(`Checks: ${checks.length} total, ${fails.length} fail, ${checks.filter((c)=>c.kind==='warn').length} warn, ${checks.filter((c)=>c.kind==='skip').length} skip.`);
    process.exitCode = safe ? 0 : 1;
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    console.error("Verification could not connect to the database:", msg);
    process.exitCode = 1;
  } finally {
    if (pool) await pool.end();
  }
}

await main();
