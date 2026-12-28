/*
 * GUARD (docs/OPEN.md Q45): the database backup is PROVEN restorable, on a
 * schedule, and a failed restore is reported.
 *
 * Prod has no PITR, and nobody here has ever exercised a platform restore. The
 * daily db-backup artifact is the restore source this repo controls, and until
 * 2026-09-23 no one had ever restored one. This test pins the drill that does:
 * the workflow exists, is scheduled, downloads the latest backup artifact,
 * decrypts it, restores into a THROWAWAY local stack (never prod), runs the
 * restore + row-count comparison script, and reports through
 * nightly-issue-sync with a status that reads the drill job.
 *
 * It also pins the script's own teeth, because a drill that restores and then
 * compares nothing is the false green this guard exists against.
 */
// @mutate .github/workflows/db-restore-drill.yml | bash scripts/db-restore-drill.sh | echo skipped
// @mutate scripts/db-restore-drill.sh | table did not restore"; FAIL=1 | table did not restore"; FAIL=0
// @mutate scripts/db-restore-drill.sh | if [ "$SIGNUP" != "1" ]; then | if false; then
// @mutate scripts/db-restore-drill.sh |   step plat -f "$DIR/platform-objects.sql" |   step plat -c 'select 1'
// @mutate .github/workflows/db-backup.yml | storage-policies.sql platform-objects.sql storage | storage-policies.sql storage
// @mutate .github/workflows/db-restore-drill.yml | select(.conclusion == "success") | select(.conclusion != "success")

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const ROOT = resolve(__dirname, "../..");
const read = (p: string) => readFileSync(resolve(ROOT, p), "utf8");
const code = (src: string) =>
  src
    .split("\n")
    .filter((l) => !/^\s*#/.test(l))
    .join("\n");

const wf = code(read(".github/workflows/db-restore-drill.yml"));
const script = code(read("scripts/db-restore-drill.sh"));
const known = read("scripts/db-restore-drill-known-errors.txt");

describe("the backup restore drill exists and has teeth", () => {
  it("is scheduled and dispatchable", () => {
    expect(wf).toMatch(/^\s{2}schedule:\s*\n\s+- cron:\s*"[^"]+"/m);
    expect(wf).toMatch(/^\s{2}workflow_dispatch:/m);
  });

  it("restores the newest successful db-backup artifact", () => {
    // Picked from an UNFILTERED list by conclusion and createdAt: the API's
    // `status=success` filter answered with a 21-day-old run on 2026-10-05
    // (drill 37275273036, nightly-red #2306) while three newer backups had
    // succeeded.
    expect(wf).toMatch(/gh run list[^\n]*-w db-backup\.yml -L \d+/);
    expect(wf).not.toMatch(/gh run list[^\n]*db-backup\.yml[^\n]*--status success/);
    expect(wf).toMatch(/--jq '\[\.\[\] \| select\(\.conclusion == "success"\)\] \| sort_by\(\.createdAt\) \| last'/);
    expect(wf).toMatch(/gh run download/);
    expect(wf).toMatch(/gpg --batch[^\n]*--decrypt/);
  });

  it("restores into a throwaway local stack, never prod", () => {
    expect(wf).toMatch(/supabase init/);
    expect(wf).toMatch(/supabase start/);
    expect(wf).toMatch(/TARGET_DB_URL:\s*postgresql:\/\/[^\n]*@127\.0\.0\.1:/);
    expect(wf).not.toMatch(/supabase link/);
    // The script refuses a hosted target outright.
    expect(script).toMatch(/\*fncmgoasalhdgfwzhsqa\*\|\*supabase\.co\*/);
  });

  it("runs the restore + comparison script as a step", () => {
    expect(wf).toMatch(/^\s+bash scripts\/db-restore-drill\.sh /m);
  });

  it("the script restores all three files and compares key tables with prod", () => {
    for (const f of ["roles", "schema", "data"]) expect(script).toContain(`-f "$DIR/${f}.sql"`);
    expect(script).toMatch(/session_replication_role = replica/);
    expect(script).toMatch(/api\.supabase\.com\/v1\/projects\/\$\{SUPABASE_PROJECT_REF\}\/database\/query/);
    const tables = /TABLES=\(([\s\S]*?)\)/.exec(script)?.[1].split(/\s+/).filter(Boolean) ?? [];
    // Floor: marketplace + money ledgers + logins.
    expect(tables.length).toBeGreaterThan(10);
    for (const t of ["auth.users", "public.profiles", "public.jobs", "public.payout_transfers", "public.disputes"]) {
      expect(tables).toContain(t);
    }
  });

  it("the script FAILS on an unexpected error, a missing table and an out-of-tolerance count", () => {
    expect(script).toMatch(/N_UNEXP" -gt 0[\s\S]{0,200}FAIL=1/);
    expect(script).toMatch(/table did not restore"; FAIL=1/);
    expect(script).toMatch(/prod has rows, restore has none"; FAIL=1/);
    expect(script).toMatch(/off by \$diff[^\n]*FAIL=1/);
    expect(script).toMatch(/exit "\$FAIL"\s*$/);
    // No comparison is not a pass.
    expect(script).toMatch(/SUPABASE_ACCESS_TOKEN[^\n]*SUPABASE_PROJECT_REF[\s\S]{0,300}exit 1/);
  });

  it("the script carries the three repairs the first drill proved necessary", () => {
    // Drill 2026-09-23: 306 of 306 functions came back anon-executable without this (prod: 17).
    expect(script).toMatch(/ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM anon/);
    expect(script).toMatch(/restored copy lets anon EXECUTE[^\n]*\n\s+FAIL=1/);
    // Drill 2026-09-23: 0 of 55 cron schedules came back; the backup must carry cron.sql and the drill must load it.
    expect(script).toMatch(/-f "\$DIR\/cron\.sql"/);
    expect(script).toMatch(/backup has no cron\.sql[\s\S]{0,160}FAIL=1/);
    expect(read(".github/workflows/db-backup.yml")).toMatch(/-C out roles\.sql schema\.sql data\.sql cron\.sql/);
    // ensure_rls is commented out of every CLI schema dump.
    expect(script).toMatch(/CREATE EVENT TRIGGER ensure_rls/);
    // Drill 2026-09-23: storage RLS policies are in no CLI dump (36 on prod).
    expect(script).toMatch(/storage RLS policies did not restore[^\n]*\n\s+FAIL=1/);
    expect(read(".github/workflows/db-backup.yml")).toMatch(/cron\.sql storage-policies\.sql/);
  });

  it("SEQ-05: our triggers on Supabase's tables and the realtime rules are backed up, restored and proven by a sign-up", () => {
    const backup = read(".github/workflows/db-backup.yml");
    expect(backup).toMatch(/pn\.nspname = 'public' and n\.nspname in \('auth', 'storage', 'realtime'\)/);
    expect(backup).toMatch(/storage-policies\.sql platform-objects\.sql storage$/m);
    expect(backup).toMatch(/grep -qx "platform-objects\.sql" listing\.txt/);
    expect(script).toMatch(/step plat -f "\$DIR\/platform-objects\.sql"/);
    // After the data: a trigger must not run on a restored row.
    expect(script.indexOf('step plat -f')).toBeGreaterThan(script.indexOf("step data -c"));
    // Missing, short, or a sign-up with no profile: each fails the drill.
    expect(script).toMatch(/backup has no platform-objects\.sql[^\n]*\n[^\n]*\n[^\n]*\n\s+FAIL=1/);
    expect(script).toMatch(/"\$PLAT" -ne "\$EXPECT_PLAT"[\s\S]{0,260}FAIL=1/);
    expect(script).toMatch(/"\$SIGNUP" != "1"[\s\S]{0,200}FAIL=1/);
    expect(script).toMatch(/for f in [^;]*\bplat; do/);
    expect(read("docs/runbooks/restore-from-backup.md")).toMatch(/9\. `psql "\$TARGET" -f sql\/platform-objects\.sql`/);
  });

  it("every known-benign restore error carries a reason", () => {
    const entries = known.split("\n").filter((l) => l.trim() && !l.startsWith("#"));
    expect(entries.length).toBeGreaterThan(0);
    for (const e of entries) {
      const [file, re, reason] = e.split("|");
      expect(["roles", "acl", "schema", "pgmq", "evt", "venue", "data", "cron"], e).toContain(file);
      expect(() => new RegExp(re), e).not.toThrow();
      expect((reason ?? "").length, e).toBeGreaterThan(40);
    }
  });

  it("reports its result through nightly-issue-sync, reading the drill job", () => {
    expect(wf).toMatch(/^\s*-?\s*uses:\s*\.\/\.github\/actions\/nightly-issue-sync\b/m);
    expect(wf).toMatch(/status:\s*\$\{\{\s*needs\.drill\.result == 'success'/);
  });
});
