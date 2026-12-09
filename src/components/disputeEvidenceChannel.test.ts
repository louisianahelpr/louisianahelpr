/**
 * Who may add follow-up evidence to a dispute, and through which write.
 *
 * A dispute an admin re-opened with rpc_supersede_dispute_decision has no
 * opener (opener_id NULL). The dialog's only evidence write was the opener's
 * own UPDATE, so on that dispute NEITHER party could attach anything to the
 * decision being re-made (round-5 lh-money-escrow review, LOW-1). Both parties
 * went through rpc_add_dispute_evidence there.
 *
 * JOB-456 (audit 12-03): a party-filed dispute was opener-only, and the side
 * that did not file was told to "add your side and photos" with nothing to do
 * it. Now any party adds photos to any OPEN dispute through the same RPC
 * (20261207105243); the PGlite proof is
 * src/test/pglite/disputeBothSidesAddEvidence.pglite.mjs.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { disputeEvidenceChannel, REOPENED_REASON_PREFIX } from "./disputeEvidenceChannel";
import { readdirSync } from "../test/helpers/trackedFiles";
import { blankSqlComments } from "../test/helpers/blankNonCode";


/**
 * The NEWEST migration's body for `name`, found by scanning every migration
 * newest-first, so a later `CREATE OR REPLACE` cannot leave this file grading a
 * superseded definition. Same shape as `newestBlock` in
 * src/lib/reliabilityLadder.parity.test.ts.
 */
function newestBody(name: string): { file: string; block: string } {
  const dir = resolve(process.cwd(), "supabase/migrations");
  const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
  const head = new RegExp(`^\\s*create\\s+(or\\s+replace\\s+)?function\\s+(public\\.)?"?${name}"?\\s*\\(`, "im");
  for (let i = files.length - 1; i >= 0; i--) {
    const sql = readFileSync(resolve(dir, files[i]), "utf8");
    const start = sql.search(head);
    if (start === -1) continue;
    const tag = sql.slice(start).match(/\bAS\s+(\$[a-z_]*\$)/i);
    expect(tag, `${name} in ${files[i]} has no dollar-quoted body`).not.toBeNull();
    const open = sql.indexOf(tag![1], start);
    const end = sql.indexOf(tag![1], open + tag![1].length);
    expect(end, `${name}'s body in ${files[i]} is unterminated`).toBeGreaterThan(open);
    return { file: files[i], block: sql.slice(start, end) };
  }
  throw new Error(`no migration defines ${name}`);
}

const ME = "user-me";
const OTHER = "user-other";

describe("disputeEvidenceChannel", () => {
  const REOPENED = `${"Re-opened by an admin after the earlier decision could not be carried out:"} Helpr account deleted\n\nOriginal dispute: …`;

  it("an admin re-opened dispute (no opener, supersede's reason) is open to either party, via the RPC", () => {
    expect(disputeEvidenceChannel({ status: "open", opener_id: null, reason: REOPENED }, ME)).toBe("reopened");
    expect(disputeEvidenceChannel({ status: "open", opener_id: null, reason: REOPENED }, OTHER)).toBe("reopened");
  });

  it("no opener is NOT always an admin re-open: a deleted opener's dispute is an ordinary 'party' one, not re-opened (round-5 LOW-2)", () => {
    expect(disputeEvidenceChannel({ status: "open", opener_id: null, reason: "The work was never delivered" }, ME)).toBe("party");
  });

  it("the client prefix is byte-identical to the one the NEWEST supersede writes (the dialog's 're-opened' label)", () => {
    // Read from the newest body by its ROLE: the string supersede CONCATENATES
    // onto the reason. JOB-456 dropped the reader side (rpc_add_dispute_evidence
    // no longer gates on the prefix: either party adds to any open dispute), so
    // the label is the prefix's only client use.
    const writer = newestBody("rpc_supersede_dispute_decision");
    const written = writer.block.match(/'([^']*carried out: ?)'\s*\|\|/);
    expect(written, `rpc_supersede_dispute_decision (${writer.file}) no longer builds the re-opened reason`).not.toBeNull();
    expect(written![1].trimEnd()).toBe(REOPENED_REASON_PREFIX);
  });

  it("JOB-456 the NEWEST rpc_add_dispute_evidence takes either party on any open dispute, and nobody else", () => {
    const reader = newestBody("rpc_add_dispute_evidence");
    expect(reader.file).toBe("20261207105243_dispute_both_sides_add_evidence_and_answer.sql");
    const body = blankSqlComments(reader.block);
    // No filer gate left: not on opener_id, not on the re-open prefix.
    expect(body).not.toMatch(/opener_id\s+IS\s+NOT\s+NULL/i);
    expect(body).not.toMatch(/position\(/i);
    // Open only.
    expect(body).toMatch(/IF _d\.status IS DISTINCT FROM 'open' THEN\s+RAISE EXCEPTION 'dispute_evidence_not_allowed'/);
    // Membership: the poster, the hired Helpr, or a crew roster member.
    expect(body).toMatch(/IF _uid IS DISTINCT FROM _customer\s+AND \(_helper IS NULL OR _uid IS DISTINCT FROM _helper\)\s+AND NOT _on_crew THEN\s+RAISE EXCEPTION 'not authorized for this job'/);
    expect(body).toMatch(/FROM public\.group_job_helpers g WHERE g\.job_id = _d\.job_id AND g\.helper_id = _uid/);
    // The caller's own uploads, and the caps.
    expect(body).toMatch(/public\.dispute_evidence_url_ok\(_url, _uid, _d\.job_id\)/);
    expect(body).toMatch(/cardinality\(_evidence_urls\) > 10/);
    expect(body).toMatch(/\) > 50 THEN/);
  });

  it("JOB-456 on a party-filed dispute the filer is 'opener' and the other side is 'party' (both can add)", () => {
    expect(disputeEvidenceChannel({ status: "open", opener_id: ME, reason: "x" }, ME)).toBe("opener");
    expect(disputeEvidenceChannel({ status: "open", opener_id: OTHER, reason: "x" }, ME)).toBe("party");
  });

  it("nothing is added once the dispute is not open, and the legacy path is unchanged", () => {
    for (const status of ["decided", "withdrawn", "superseded"]) {
      expect(disputeEvidenceChannel({ status, opener_id: null, reason: REOPENED }, ME)).toBe("closed");
    }
    expect(disputeEvidenceChannel(null, ME)).toBe("legacy");
  });

  it("JOB-456 DisputeTimelineDialog routes every open-dispute upload through rpc_add_dispute_evidence", () => {
    const src = readFileSync("src/components/DisputeTimelineDialog.tsx", "utf8");
    expect(src).toContain("disputeEvidenceChannel(");
    expect(src).toContain('"rpc_add_dispute_evidence"');
    expect(src).toContain('const canAddEvidence = evidenceChannel !== "closed";');
    // No direct write to disputes is left (it was opener-only by RLS, and last-write-wins).
    expect(src).not.toMatch(/from\("disputes"\)\s*\.update\(/);
    // Not deployed yet (a PGRST202 naming no other signature, Q2190) is told plainly, not reported as a defect.
    expect(src).toContain('isMissingRpcNamed(rpcErr, "rpc_add_dispute_evidence")');
  });
});

// A NULL opener alone is not an admin re-open: a dispute whose opener DELETED
// their account is also opener_id NULL (deletion anonymises), and collapsing
// the two would hand either party a write into a dispute nobody may add to.
// @mutate src/components/disputeEvidenceChannel.ts | return isAdminReopened(dispute) ? "reopened" : "party"; | return "reopened";
// The prefix check is what distinguishes them.
// @mutate src/components/disputeEvidenceChannel.ts | (dispute.reason ?? "").startsWith(REOPENED_REASON_PREFIX) | true
// JOB-456: a closed dispute takes nothing, from either side.
// @mutate src/components/disputeEvidenceChannel.ts | if (dispute.status !== "open") return "closed"; |
// JOB-456: the filer stays "opener", the other side is "party".
// @mutate src/components/disputeEvidenceChannel.ts | if (dispute.opener_id !== null && dispute.opener_id === userId) return "opener"; | if (dispute.opener_id === null) return "opener";
