// R18 — the money duplications that had NO real guard.
//
// The project already keeps 14 client<->edge parity tests. The audit found
// five money facts that are duplicated but were NOT covered by any of them,
// which is the dangerous combination: a copy that looks guarded because its
// neighbours are.
//
// Each block below states the duplication, then asserts it from BOTH sides —
// reading the real source (module export, edge source text, or migration SQL)
// rather than restating the number in the test. A test that restates the
// constant it is guarding proves nothing: escrowTiming.parity.test.ts did
// exactly that, asserting `APPROVAL_WINDOW_HOURS === 48` against a comment
// quoting the cron, so the cron could change and every test still passed.
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { formatPriceFloor } from "@/lib/format";
import { STRIPE_PCT, STRIPE_FLAT_CENTS } from "@/lib/stripeFees";
// Edge config that is plain TS (no Deno imports at module scope), imported
// directly — the same pattern escrowTiming.parity.test.ts already uses.
import {
  APPROVAL_WINDOW_HOURS,
  STANDARD_PAYOUT_HOURS_AFTER_APPROVAL,
} from "../../supabase/functions/_shared/escrowTiming";

const FUNCTIONS_DIR = join(process.cwd(), "supabase", "functions");
const MIGRATIONS_DIR = join(process.cwd(), "supabase", "migrations");

const readFn = (rel: string) => readFileSync(join(FUNCTIONS_DIR, rel), "utf8");

function newestMigrationDefining(needle: string, bodyPattern: RegExp): string {
  const hits = readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith(".sql"))
    .map((f) => [f, readFileSync(join(MIGRATIONS_DIR, f), "utf8")] as const)
    .filter(([, sql]) => sql.includes(needle) && bodyPattern.test(sql))
    .sort(([a], [b]) => a.localeCompare(b));
  expect(hits.length, `no migration defines ${needle} with ${bodyPattern}`).toBeGreaterThan(0);
  return hits[hits.length - 1][1];
}

describe("R18 — money duplications that had no guard", () => {
  // ── 1. formatPayoutDollars (edge) ↔ formatPriceFloor (client) ───────────
  //
  // Byte-identical implementations of the floor-don't-round payout rule, in
  // two files, with no test. This is the rule that keeps a payout figure from
  // ever reading ABOVE the payout, so drift here overstates money owed.
  it("the edge and client payout formatters agree, floor and all", () => {
    const edgeSrc = readFn("_shared/money.ts");

    // The edge copy must go through the payout's own cents (FTU-0805) — assert on its source,
    // since the client can't import Deno TS.
    //
    // WAS A PROXIMITY ASSERTION, and that is why it is now a body extraction.
    // `toContain("Math.floor")` passed on a `Math.floor` ANYWHERE in the file,
    // and `/formatPayoutDollars[\s\S]{0,400}Math\.round/` only refused a round
    // within 400 characters of the NAME — so moving the function down the file,
    // or adding a second helper between them, would have silently disarmed
    // both. Read the function's own brace-balanced body and assert inside it.
    const body = (() => {
      const at = edgeSrc.indexOf("export function formatPayoutDollars");
      expect(at, "formatPayoutDollars is gone from _shared/money.ts").toBeGreaterThanOrEqual(0);
      const open = edgeSrc.indexOf("{", at);
      let depth = 0;
      let i = open;
      for (; i < edgeSrc.length; i++) {
        if (edgeSrc[i] === "{") depth++;
        else if (edgeSrc[i] === "}") {
          depth--;
          if (depth === 0) break;
        }
      }
      return edgeSrc.slice(open, i + 1);
    })();
    expect(body, "the edge payout formatter must use the payout's own cents").toContain("formatExactDollars(roundPayoutDownCents(amount * 100) / 100)");
    expect(body, "the edge payout formatter must never round UP a payout").not.toMatch(
      /Math\.(round|ceil|floor)|toFixed/,
    );

    // And the client's behaviour is pinned on the cases that carry cents:
    // they are shown, never dropped and never lifted.
    // (formatPriceFloor returns a bare grouped number; callers supply the $.)
    expect(formatPriceFloor(83.6)).toBe("83.60");
    expect(formatPriceFloor(83.99)).toBe("83.99");
    expect(formatPriceFloor(84)).toBe("84");
    expect(formatPriceFloor(0.99)).toBe("0.99");
    expect(formatPriceFloor(1234.99)).toBe("1,234.99");
  });

  // ── 2. escrow timing: the cron, not a comment ──────────────────────────
  //
  // auto-release-payment hardcodes its two windows as `48 * 60 * 60 * 1000`
  // and `24 * 60 * 60 * 1000` and imports nothing. The existing parity test
  // asserted the constants against literals restated in the test body, with
  // the cron quoted only in a comment — so changing the cron left every test
  // green. This reads the cron's own arithmetic back out.
  // Owner 2026-10-23: the cutoff is the poster's APPROVAL window, read from the shared constant (past it an
  // unapproved job is escalated, never paid), and the payout time comes from the shared function anchored on
  // the poster's approval. A literal hour count in the cron is the drift this catches.
  // @mutate supabase/functions/auto-release-payment/index.ts | const cutoff = new Date(Date.now() - hoursToMs(APPROVAL_WINDOW_HOURS)).toISOString(); | const cutoff = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
  it("escrowTiming matches the arithmetic auto-release-payment actually runs", () => {
    const cron = readFn("auto-release-payment/index.ts");
    const hoursInSource = [...cron.matchAll(/(\d+)\s*\*\s*60\s*\*\s*60\s*\*\s*1000/g)]
      .map((m) => Number(m[1]));
    expect(hoursInSource, "auto-release-payment restates an hour count instead of escrowTiming").toEqual([]);
    expect(cron).toMatch(/const cutoff = new Date\(Date\.now\(\) - hoursToMs\(APPROVAL_WINDOW_HOURS\)\)\.toISOString\(\);/);
    expect(cron).toMatch(/const payoutTime = standardPayoutAtIso\(instantIds\.has\(job\.id\) \? null : job\.poster_completed_at\);/);
    expect(APPROVAL_WINDOW_HOURS).toBe(24);
    expect(STANDARD_PAYOUT_HOURS_AFTER_APPROVAL).toBe(72);
  });

  // ── 3. Stripe's cut, hardcoded a third time in SQL ─────────────────────
  //
  // get_payout_batches() computes the Stripe fee inline with literal 0.029
  // and 30 — a third copy of numbers that stripeFees.ts owns on the client
  // and _shared/stripeFees.ts owns on the edge, and the only one no test
  // could see.
  it("the payout-batch SQL uses the same Stripe percentage as the TS copies", () => {
    // The newest migration that both defines the function AND carries the fee
    // arithmetic — later migrations touch grants only and would match the name
    // without containing a number to check.
    const sql = newestMigrationDefining("get_payout_batches", /\(1\s*-\s*0\.\d+\)/);

    const pctLiterals = [...sql.matchAll(/0\.0\d{2}/g)].map((m) => Number(m[0]));
    expect(
      pctLiterals,
      `get_payout_batches should net Stripe's percentage at ${STRIPE_PCT}`,
    ).toContain(STRIPE_PCT);

    // Deliberately NOT asserting the 30¢ flat fee here: it is charged once per
    // CHARGE, and this expression nets a single line item (the urgent fee), so
    // a flat term would be wrong. STRIPE_FLAT_CENTS is referenced so this
    // decision is visible to the next reader rather than looking like an
    // omission.
    expect(STRIPE_FLAT_CENTS).toBeGreaterThan(0);
  });

  // ── 5. the Stripe product → tier map, now single-source ────────────────
  //
  // This was copy-pasted from stripe-webhook/constants.ts into
  // check-pro-subscription. They agreed by luck; a product added to one and
  // not the other mis-grants a paid tier. Both now import _shared. This guard
  // fails if anyone re-introduces a literal map.
  it("no edge function re-declares its own PRODUCT_TO_TIER map", () => {
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(join(FUNCTIONS_DIR, dir), { withFileTypes: true })) {
        const rel = join(dir, entry.name);
        if (entry.isDirectory()) walk(rel);
        else if (entry.name.endsWith(".ts")) {
          const src = readFileSync(join(FUNCTIONS_DIR, rel), "utf8");
          // A declaration (not an import or a re-export) of the map.
          // _shared/productTiers.ts IS the canonical definition.
          const isCanonical = rel.replace(/\\/g, "/").endsWith("_shared/productTiers.ts");
          if (!isCanonical && /(?:const|let|var)\s+PRODUCT_TO_TIER\s*:/.test(src)) {
            offenders.push(rel);
          }
        }
      }
    };
    walk(".");
    expect(
      offenders,
      "PRODUCT_TO_TIER must be imported from _shared/productTiers.ts, not re-declared",
    ).toEqual([]);
  });

  // ── 6. helper take-home on an unsettled job ────────────────────────────
  //
  // There was an edge copy of this math for the weekly Helpr report. The report
  // and its copy were removed on 2026-12-24 (memberships are retired), so the
  // rules it broke are pinned on the one copy left: a group job is split by the
  // roster (the report mailed a 3-person job's full budget to each Helpr), and
  // the escrow-time 10% stamp counts only once the job is paid out.
  it("helper take-home splits a group job and trusts the stamp only after payout", async () => {
    const client = await import("@/lib/helperEarnings");
    const unsettled = { budget: 120, platform_fee_amount: 12, helper_fee_percent: 10, payment_status: "payout_pending" };
    const settled = { ...unsettled, payment_status: "released" };
    // Elite helper (8%): unsettled follows the live tier, settled honours the stamp.
    expect(client.helperTakeHomeDollars(unsettled, 8)).toBeCloseTo(110.4, 10);
    expect(client.helperTakeHomeDollars(settled, 8)).toBeCloseTo(108, 10);
    // An omitted payment_status means "already paid out".
    expect(client.isSettledForDisplay({ budget: 120 })).toBe(true);
    // The group case is a THIRD of the naive gross, not the gross.
    const group = { budget: 300, is_group_job: true, helpers_needed: 3, helper_fee_percent: 12, urgent_fee: 10 };
    expect(client.helperShareCount(group)).toBe(3);
    expect(client.helperTakeHomeDollars(group, 12)).toBeLessThan(120);
    // Bad roster values degrade to "one helper", never divide by zero.
    for (const helpers_needed of [0, null]) {
      expect(client.helperShareCount({ budget: 100, is_group_job: true, helpers_needed, helper_fee_percent: 10 })).toBe(1);
    }
  });

  // ── 7. the boost discount the dialog has to quote ──────────────────────
  //
  // BOOST_DISCOUNT_PCT lived inline in create-boost-payment, so the client
  // could only transcribe the rule — and it drifted, quoting $3 to posters
  // Stripe charged $2.40. Promoted to _shared; this pins the two sides.
  it("the boost discount and floor are the same on both sides", async () => {
    const edgeSrc = readFn("_shared/productPrices.ts");
    const client = await import("@/lib/productPrices");

    const edgePct = Number(/BOOST_DISCOUNT_PCT\s*=\s*(\d+)/.exec(edgeSrc)?.[1]);
    const edgeFloor = Number(/BOOST_MIN_UNIT_AMOUNT_CENTS\s*=\s*(\d+)/.exec(edgeSrc)?.[1]);
    const edgeFee = Number(/BOOST_FEE_CENTS\s*=\s*(\d+)/.exec(edgeSrc)?.[1]);

    expect(edgePct).toBe(client.BOOST_DISCOUNT_PCT);
    expect(edgeFloor).toBe(client.BOOST_MIN_UNIT_AMOUNT_CENTS);
    expect(edgeFee).toBe(client.BOOST_FEE_CENTS);

    // create-boost-payment must read the shared constants, not local copies.
    const boostFn = readFn("create-boost-payment/index.ts");
    expect(boostFn).not.toMatch(/const\s+BOOST_DISCOUNT_PCT\s*=/);
  });
});

// Proof this guard can fail: treat every row as settled, the shape the weekly
// report shipped with, which emailed an Elite helper the escrow-time 10% stamp
// instead of their 8% tier rate.
// @mutate src/lib/helperEarnings.ts | return job.payment_status === "released"; | return true;
