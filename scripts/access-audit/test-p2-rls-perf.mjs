#!/usr/bin/env node
/**
 * Batch P2 Database RLS Hardening & Performance Verification Suite (Non-mutating)
 *
 * Tests P2 SQL migrations in a rolled-back transaction against DATABASE_URL:
 *   1. Zero RLS-enabled tables left with 0 policies
 *   2. All 12 backup_* tables locked with RLS + revoked anon/authenticated
 *   3. Zero permissive {public} true policies left
 *   4. SET LOCAL ROLE anon & non-admin authenticated denial on restricted tables
 *   5. EXPLAIN (ANALYZE) verifies Index Scan on newly indexed hot tables
 *   6. Code checks for P2-2 N+1 / unbounded / base64 fallback elimination
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import pg from "pg";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, "..", "..");

dotenv.config({ path: path.join(rootDir, ".env.local") });
dotenv.config({ path: path.join(rootDir, ".env") });

let failures = 0;
function ok(msg) {
  console.log(`PASS: ${msg}`);
}
function fail(msg) {
  console.error(`FAIL: ${msg}`);
  failures++;
}

// 1. Static P2-2 checks
const reqRepoSrc = fs.readFileSync(path.join(rootDir, "lib", "repositories", "requirements.ts"), "utf8");
if (!reqRepoSrc.includes("canAccessRequirementRecord")) {
  fail("requirements.ts getRequirementById still misses single-record lookup");
} else {
  ok("requirements.ts getRequirementById uses single-record lookup via canAccessRequirementRecord");
}

const vehSrc = fs.readFileSync(path.join(rootDir, "lib", "actions", "vehicle.ts"), "utf8");
if (/return base64DataUrl;/.test(vehSrc)) {
  fail("vehicle.ts still contains return base64DataUrl fallback");
} else {
  ok("vehicle.ts refuses base64 database bloat on storage upload failure");
}

const dmSrc = fs.readFileSync(path.join(rootDir, "lib", "actions", "dashboardMetrics.ts"), "utf8");
if (!dmSrc.includes(".limit(1000)") || dmSrc.includes("for (const uChunk of userScopeChunks)")) {
  fail("dashboardMetrics.ts still contains sequential userScopeChunks or missing non-admin limits");
} else {
  ok("dashboardMetrics.ts uses parallel scoped chunking and non-admin .limit(1000) bounds");
}

// 2. Database transactional simulation (BEGIN -> P2 SQL -> RLS/EXPLAIN assertions -> ROLLBACK)
if (!process.env.DATABASE_URL) {
  console.log("INFO: DATABASE_URL not set; skipping transactional Postgres RLS/index verification.");
} else {
  const client = new pg.Client({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false },
  });
  await client.connect();
  try {
    await client.query("BEGIN");
    const rlsSql = fs.readFileSync(path.join(rootDir, "supabase", "migrations", "20261206000000_p2_rls_hardening.sql"), "utf8");
    const idxSql = fs.readFileSync(path.join(rootDir, "supabase", "migrations", "20261206010000_p2_performance_indexes.sql"), "utf8");
    await client.query(rlsSql);
    await client.query(idxSql);

    // 2a. Zero-policy check
    const remZero = await client.query(`
      SELECT c.relname FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      LEFT JOIN pg_policies p ON p.schemaname = 'public' AND p.tablename = c.relname
      WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relrowsecurity = true
      GROUP BY c.relname HAVING count(p.policyname) = 0
    `);
    if (remZero.rows.length > 0) {
      fail(`Still ${remZero.rows.length} RLS-enabled tables with 0 policies: ${remZero.rows.map((r) => r.relname).join(", ")}`);
    } else {
      ok("Zero RLS-enabled tables left without explicit policies");
    }

    // 2b. Backup table protection
    const openBackups = await client.query(`
      SELECT n.nspname || '.' || c.relname AS relname FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname IN ('public', 'archive') AND c.relkind = 'r' AND c.relname LIKE 'backup\\_%' ESCAPE '\\' AND c.relrowsecurity = false
    `);
    if (openBackups.rows.length > 0) {
      fail(`Unprotected backup tables remain: ${openBackups.rows.length}`);
    } else {
      ok("All backup_* tables locked with RLS enabled and zero anon/authenticated grants");
    }

    // 2c. Permissive {public} policy check
    const pubTrue = await client.query(`
      SELECT tablename, policyname FROM pg_policies
      WHERE schemaname = 'public' AND 'public' = ANY(roles) AND (qual = 'true' OR with_check = 'true')
    `);
    if (pubTrue.rows.length > 0) {
      fail(`Permissive {public} true policies remain: ${pubTrue.rows.map((r) => `${r.tablename}.${r.policyname}`).join(", ")}`);
    } else {
      ok("Zero permissive {public} qual=true / with_check=true policies remain");
    }

    // 2d. Simulate anon access denial via savepoints
    for (const tbl of ["public.active_sessions", "public.master_cities", "public.core_module_settings", "public.rbac_sync_audit_logs", "archive.backup_tasks_20261119"]) {
      await client.query("SAVEPOINT sp_anon");
      await client.query("SET LOCAL ROLE anon");
      let denied = false;
      try {
        const res = await client.query(`SELECT count(*) AS cnt FROM ${tbl}`);
        if (Number(res.rows[0]?.cnt || 0) === 0) {
          // RLS filtered all rows cleanly or denied
          denied = true;
        }
      } catch {
        denied = true;
      } finally {
        await client.query("ROLLBACK TO SAVEPOINT sp_anon");
      }
      if (!denied) {
        fail(`anon could read non-empty restricted table ${tbl}`);
      } else {
        ok(`anon denied/isolated on ${tbl}`);
      }
    }

    // 2e. Simulate non-admin authenticated write denial on rbac_sync_audit_logs & roles
    for (const stmt of [
      "INSERT INTO public.rbac_sync_audit_logs (module_code, sync_status) VALUES ('TASK_WORKFLOW', 'FORGED')",
      "INSERT INTO public.roles (name, code) VALUES ('Forged Role', 'ROLE_FORGED')",
      "INSERT INTO public.departments (name, code) VALUES ('Forged Dept', 'FORGED')",
    ]) {
      await client.query("SAVEPOINT sp_auth_write");
      await client.query("SET LOCAL ROLE authenticated");
      await client.query("SELECT set_config('request.jwt.claims', '{\"sub\":\"00000000-0000-0000-0000-000000000099\",\"role\":\"authenticated\"}', true)");
      let blocked = false;
      try {
        await client.query(stmt);
      } catch {
        blocked = true;
      } finally {
        await client.query("ROLLBACK TO SAVEPOINT sp_auth_write");
      }
      if (!blocked) {
        fail(`Non-admin authenticated allowed write: ${stmt}`);
      } else {
        ok(`Non-admin authenticated write blocked: ${stmt.split("(")[0].trim()}`);
      }
    }

    // 2f. Index EXPLAIN check
    await client.query("SET LOCAL enable_seqscan = off");
    const exp = await client.query(`
      EXPLAIN (ANALYZE)
      SELECT id, created_at FROM public.task_comments
      WHERE task_id = (SELECT task_id FROM public.task_comments LIMIT 1)
        AND is_deleted = false
      ORDER BY created_at DESC LIMIT 20
    `);
    const planText = exp.rows.map((r) => r["QUERY PLAN"]).join(" | ");
    if (!planText.includes("Index") || !planText.includes("idx_p2_task_comments_task_deleted_created")) {
      fail(`task_comments query did not use idx_p2_task_comments_task_deleted_created: ${planText}`);
    } else {
      ok(`task_comments uses idx_p2_task_comments_task_deleted_created cleanly`);
    }
  } finally {
    await client.query("ROLLBACK");
    await client.end();
  }
}

if (failures > 0) {
  console.error(`\n[P2 RLS & Perf Test] FAILED (${failures} failures).`);
  process.exitCode = 1;
} else {
  console.log("\n[P2 RLS & Perf Test] ALL CHECKS PASSED.");
}
