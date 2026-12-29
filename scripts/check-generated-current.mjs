#!/usr/bin/env node
/**
 * GENERATED FILES ARE CURRENT — regenerate every committed inventory and fail
 * if the committed copy differs.
 *
 * Owner, 2026-09-23: "nothing at all should ever be stale ... make sure every
 * single number is updated according to what it does paths workflows buttons
 * everything". That night: COVERAGE.md was three weeks old (5 of 39 lanes
 * "reported"; the truth was 38 of 46), ROLLUP.md and COVERAGE.md disagreed on
 * the open-finding count (397 vs 284) because they folded the bus differently,
 * SURFACE.md's prose quoted overlay counts from an earlier run (139/109 against
 * its own table's 151/117) and a notification count its parser inflated (21;
 * prod holds 18), and the GUARD-BURNDOWN score was hand-typed under a banner
 * saying "do not hand-edit". None of that was a wrong measurement — every one
 * was a generator nobody re-ran.
 *
 * So this runs every generator that can run in CI (no browser, no prod
 * secrets), compares its output with what is committed, and names the file and
 * the command that refreshes it. Generators that need a browser or prod are
 * registered too (EVIDENCE), with the workflow that refreshes them; their age
 * is enforced by scripts/check-staleness.mjs.
 *
 * COMPLETENESS IS DERIVED, not claimed. Three scans must be fully covered by
 * this file's registries, and a registry entry the scan no longer finds is
 * itself a failure (both directions):
 *   1. every script under scripts/ that writes a file,
 *   2. every committed file that declares itself generated (a "do not
 *      hand-edit" / GENERATED header, or a `<!-- generated:` block),
 *   3. every committed JSON that carries a measurement timestamp
 *      (scripts/check-staleness.mjs listEvidence()).
 *
 * Usage:
 *   node scripts/check-generated-current.mjs            # regenerate + diff + coverage scans
 *   node scripts/check-generated-current.mjs --only <id>[,<id>]
 *   node scripts/check-generated-current.mjs --list     # print the inventory table
 *   node scripts/check-generated-current.mjs --outputs  # every CI generator's output path, one per line
 *   node scripts/check-generated-current.mjs --fix      # regenerate all in place (npm run inventories:refresh)
 *   ... --skip-post-merge                               # leave the whole-tree totals (postMerge: true) alone: land.sh and PR attribution
 *   node scripts/check-generated-current.mjs --attribute --head <sha> --base <sha>
 *                                                       # PR CI after exit 3: whose drift is it?
 *
 * Exit codes: 0 current; 1 a generator crashed, a registry scan found a gap,
 * or (with --attribute) the PR itself left an inventory stale; 3 DRIFT, when
 * every problem is a committed output that differs from its regenerated copy.
 *
 * WHY DRIFT IS ITS OWN EXIT (2026-10-01, PR #2051). Several outputs are
 * AGGREGATE counts over the whole tree (the vacuity report's guard total, the
 * burn-down score, the OPEN.md queue score). Two branches that each add a guard
 * both change "guards": 1284 to 1285; git merges that text cleanly to 1285 while
 * the merged tree has 1286. Main's required checks are not strict, so a PR that
 * went green on an older main merges without re-running, and main is stale with
 * no one at fault. Before this, every open PR's merge-ref check then went red on
 * a count it never touched (#2051: "guards 1285, regenerated 1286"). Now:
 *   - a PR whose merge ref drifts is judged on its OWN tree (--attribute): red
 *     only for an output stale at the PR head that was current at its merge
 *     base, i.e. the PR changed inputs and did not regenerate;
 *   - drift on main is not the pusher's failure: staleness-watch.yml's land
 *     job regenerates main and lands it through the bot/refresh/inventories PR
 *     on the push that drifted, not the next night. The nightly run stays
 *     strict, so a refresh that never lands still goes red.
 *
 * POST-MERGE TOTALS (owner, 2026-10-04: "generate shared docs after merge, not in
 * every PR"). The generators marked postMerge (vacuity report, burn-down, queue
 * score, scoreboard, audit coverage/surface/rollup) count the WHOLE tree, so
 * every landing that regenerated them touched the same lines and conflicted with
 * every other landing. Now land.sh and the PR check pass --skip-post-merge:
 * branches never regenerate them and are never blamed for them, and
 * staleness-watch.yml regenerates main (hourly main batch) and lands it as
 * bot/refresh/inventories. Main's own check (push, nightly) stays strict.
 *
 * Run per push by test.yml, at most hourly on main HEAD by staleness-watch.yml's
 * main batch (2026-11-20; it was a push trigger, so a docs-only commit is
 * covered too), nightly by staleness-watch.yml, and by
 * `npm run gate`.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { listEvidence } from "./check-staleness.mjs";
import { archivePathFor } from "./lib/openQueue.mjs";

export const REPO = resolve(import.meta.dirname, "..");

/**
 * CI-runnable generators, in dependency order (COVERAGE reads SURFACE).
 * `volatile`: lines/keys that legitimately change on every run and are
 * normalised away before comparing — kept to the timestamp only.
 */
export const GENERATED = [
  {
    // Holistic review 11-18 H5: gift-guide search reads product names from this index (lazy, on first keystroke).
    id: "gift-guide-search-index",
    script: "scripts/gift-guide-search-index.mjs",
    cmd: ["node", "scripts/gift-guide-search-index.mjs"],
    outputs: ["src/content/giftGuideSearchIndex.json"],
    what: "every gift-guide product name with its link and the guide it sits in, for item search",
  },
  {
    // Owner 2026-11-22 ("Number on the right"): the gift guides menu's Holiday Hub number, as the minute each item leaves the list.
    id: "gift-guide-rail-counts",
    script: "scripts/gift-guide-rail-counts.mjs",
    cmd: ["node", "scripts/gift-guide-rail-counts.mjs"],
    outputs: ["src/content/giftGuideRailCounts.json"],
    what: "the Holiday Hub's listed count schedule (items listed all season, and the minute each other item leaves), for the gift guides menu's number",
  },
  {
    // Owner 2026-11-21 ("the colors on the cover need to match the color when you click into the guide"): each cover's
    // and share image's content hash, the ?v= on its URL, so a redrawn cover is never served from an old cache.
    id: "gift-guide-cover-versions",
    script: "scripts/gift-guide-cover-versions.mjs",
    cmd: ["node", "scripts/gift-guide-cover-versions.mjs"],
    outputs: ["src/lib/giftGuideCoverVersions.mjs"],
    what: "the first 8 hex of each gift guide cover's and share image's MD5, the ?v= cache key on their URLs",
  },
  {
    // Owner pop-up 2026-11-22 9:40 PM ("Q&A + updated date + byline"): each guide page's "Updated" day, moved only when
    // that page's data changes (src/lib/guideQa.mjs).
    id: "guide-updated",
    script: "scripts/guide-updated.mjs",
    cmd: ["node", "scripts/guide-updated.mjs"],
    outputs: ["src/content/guideUpdated.mjs"],
    what: "each Q&A guide page's data fingerprint and the day it last changed, the Q&A's Updated line",
  },
  {
    // SURFACE.md's toast count is read from this same scanner (Q228).
    id: "toast-inventory",
    script: "scripts/toast-inventory.mjs",
    cmd: ["node", "scripts/toast-inventory.mjs"],
    outputs: ["docs/audit/toast-inventory.json"],
    what: "every toast call in src/ with its title/description copy (literal / template / dynamic), render status under toastPolicy, raw-error leaks",
  },
  {
    id: "surface",
    postMerge: true,
    script: "scripts/audit-surface.mjs",
    cmd: ["node", "scripts/audit-surface.mjs"],
    outputs: ["docs/audit/launch-2026-09/SURFACE.md"],
    what: "routes, tabs, views, overlays, toasts, flows, forms, admin files, emails, notification types",
  },
  {
    id: "rollup",
    postMerge: true,
    script: "scripts/audit-bus.mjs",
    cmd: ["node", "scripts/audit-bus.mjs", "rollup"],
    outputs: ["docs/audit/launch-2026-09/ROLLUP.md"],
    what: "launch-audit findings by severity; open / blocker / fixed counts",
  },
  {
    id: "coverage",
    postMerge: true,
    script: "scripts/audit-coverage.mjs",
    cmd: ["node", "scripts/audit-coverage.mjs"],
    outputs: ["docs/audit/launch-2026-09/COVERAGE.md"],
    what: "audit lanes reported / not started; findings per lane; surface classes",
  },
  {
    id: "form-inventory",
    script: "scripts/form-inventory.mjs",
    cmd: ["node", "scripts/form-inventory.mjs"],
    outputs: ["docs/audit/form-inventory.md"],
    what: "files rendering form controls, grouped by route",
  },
  {
    id: "sitemap",
    script: "scripts/generate-sitemap.mjs",
    cmd: ["node", "scripts/generate-sitemap.mjs"],
    outputs: ["public/sitemap.xml"],
    what: "public URLs (also sitemap-drift.yml)",
  },
  {
    // Owner pop-up 2026-11-22 9:40 PM ("llms.txt"): the site map for AI assistants, from the sitemap (runs after it).
    id: "llms-txt",
    script: "scripts/generate-llms-txt.mjs",
    cmd: ["node", "scripts/generate-llms-txt.mjs"],
    outputs: ["public/llms.txt"],
    what: "public/llms.txt: the gift guides, Holiday Hub, 25 Days and about pages from the sitemap, each with its description",
  },
  {
    id: "vacuity-report",
    postMerge: true,
    script: "scripts/vacuity/index.mjs",
    cmd: ["node", "scripts/vacuity/index.mjs", "--report", "--no-mutate"],
    // index.mjs exits 1 when the vacuity gate itself is red; the report is
    // still written, and the gate's own failure is vacuity.yml's to report.
    allowNonZeroExit: true,
    outputs: ["docs/audit/vacuity-report.json"],
    volatile: [/^\s*"generated": "[^"]*",?$/],
    what: "guards, registrations, empty-inventory / self-referential classes",
  },
  {
    id: "burndown",
    postMerge: true,
    script: "scripts/burndown-score.mjs",
    cmd: ["node", "scripts/burndown-score.mjs"],
    outputs: ["docs/GUARD-BURNDOWN.md"],
    what: "guard burn-down score table (proven / exempt / owed per scope)",
  },
  {
    // BEFORE queue-count: moves done items to the dated archive; the counts,
    // which read OPEN.md + archives (scripts/lib/openQueue.mjs), do not move.
    id: "archive-done",
    script: "scripts/archive-done.mjs",
    cmd: ["node", "scripts/archive-done.mjs", "--write"],
    outputs: ["docs/OPEN.md", archivePathFor(new Date().toISOString().slice(0, 10))],
    // A new month's archive has no file until its first done item moves in
    // (2026-10-01: every land.sh and staleness run crashed on the missing file).
    // Absent on both sides is current; committed but not produced still fails.
    mayBeAbsent: [archivePathFor(new Date().toISOString().slice(0, 10))],
    what: "docs/OPEN.md holds live items only; done items move verbatim to docs/archive/OPEN-done-YYYY-MM.md (Q16)",
  },
  {
    id: "queue-count",
    postMerge: true,
    script: "scripts/queue-count.mjs",
    cmd: ["node", "scripts/queue-count.mjs", "--write"],
    outputs: ["docs/OPEN.md"],
    what: "the OPEN.md queue score line (done / partly done / open), owner 2026-09-23",
  },
  {
    // AFTER queue-count: the Everything-open block restates the queue score.
    // Offline, this recomputes the LOCAL rows (queue, audit bus, burn-down,
    // baselines) and carries the LIVE section (CI runs, prod SQL, issues,
    // branches) forward verbatim — so the diff here is deterministic, and the
    // live section's shape is checked by the script itself. Its AGE is
    // check-staleness.mjs's job; `node scripts/scoreboard.mjs --write` and
    // .github/workflows/scoreboard.yml re-measure it (Q58/Q59).
    id: "scoreboard",
    postMerge: true,
    script: "scripts/scoreboard.mjs",
    cmd: ["node", "scripts/scoreboard.mjs"],
    outputs: ["docs/SCOREBOARD.md", "docs/OPEN.md"],
    what: "the scoreboard (pass / fail / total per signal) and OPEN.md's Everything-open block, owner 2026-09-23",
  },
];

/**
 * Generators that need a browser or prod. They cannot be regenerated here; each
 * names the workflow that refreshes it and how its currency is enforced.
 */
export const EVIDENCE = [
  {
    id: "loading-states",
    script: "scripts/audit/measure-loading-states.mjs",
    outputs: ["docs/audit/loading-states/measurements.json"],
    refresh: "npm run loading-states:measure (browser + test accounts)",
    refreshedBy: ".github/workflows/loading-states-refresh.yml (daily 17:17 UTC; uploads the fresh set and lands measurements.json through an auto-merging refresh PR, Q57)",
    checkedBy: "check-loading-state-shape.mjs on the FRESH measurement in that run; check-staleness.mjs binds currency to its last successful run (2 days)",
  },
  {
    id: "write-contract",
    script: "scripts/audit/write-contract.mjs",
    outputs: ["scripts/audit/write-contract.snapshot.json"],
    refresh: "node scripts/audit/write-contract.mjs --refresh (prod schema, read-only)",
    refreshedBy: ".github/workflows/write-contract-refresh.yml (weekly; a drift is landed through an auto-merging refresh PR, Q57)",
    checkedBy: "write-contract-refresh.yml --check-drift",
  },
  {
    id: "supabase-types",
    script: "scripts/check-types-fresh.mjs",
    outputs: ["src/integrations/supabase/types.ts"],
    refresh: "npm run db:types (SUPABASE_ACCESS_TOKEN)",
    refreshedBy: "by the committer after a migration; db-deploy.yml and db-drift-detect.yml (nightly) fail when it drifts from prod",
    checkedBy: "scripts/check-types-fresh.mjs",
  },
  {
    id: "overlay-sweep",
    script: "e2e/happy-path/overlay-sweep.spec.ts",
    outputs: ["e2e/happy-path/overlay-sweep.baseline.json"],
    refresh: "UPDATE_BASELINE=1 npx playwright test e2e/happy-path/overlay-sweep.spec.ts",
    refreshedBy: ".github/workflows/ui-sweep.yml (overlay mode, weekly) — asserts both directions",
    checkedBy: "check-staleness.mjs: last successful Friday scheduled ui-sweep.yml run",
  },
  {
    id: "open-feeds",
    script: "scripts/open-sync-trackers.mjs",
    outputs: ["docs/audit/open-feeds.json"],
    refresh: "node scripts/open-sync-trackers.mjs (gh + prod ops_alert_ledger, read-only; also mirrors new sources into docs/OPEN.md)",
    refreshedBy: ".github/workflows/scoreboard.yml (measures the feeds, then lands the snapshot + OPEN.md items through its refresh PR)",
    checkedBy: "src/test/openFeedsMirrored.test.ts (every open source in the snapshot has a not-done OPEN.md item)",
  },
  {
    id: "gift-guide-picks",
    script: "scripts/gift-guide-picks.mjs",
    outputs: ["src/content/giftGuidePicks.ts", "src/content/giftGuideSeo.mjs"],
    refresh: "node scripts/gift-guide-picks.mjs (reads the lead's researched picks in ~/Desktop/Gift-guide-picks; not in CI)",
    refreshedBy: "by the committer when the lead hands over new or changed pick files (content, not a count)",
    checkedBy: "src/test/giftGuidesPage.test.tsx (two-way link allowlist, Amazon tag, no prices) + src/test/giftGuidesExtras.test.tsx (badges, loaded guides)",
  },
  {
    id: "theme-guide-import",
    script: "scripts/theme-guide-import.mjs",
    outputs: ["scripts/gift-guide-themes/index.mjs"],
    refresh: "node scripts/theme-guide-import.mjs <slug> \"<Theme name>\" <research folder> (reads a research lane's folder in ~/.lh-shots/theme-guides-1124; not in CI)",
    refreshedBy: "by the committer when a research lane hands over a themed kids guide (content, not a count)",
    checkedBy: "src/test/giftGuideThemes1124.test.tsx (every live theme: rows file, registry and names map two-way; chunk, page, menu, card and cover)",
  },
  {
    id: "kids-theme-moves",
    script: "scripts/kids-theme-moves.mjs",
    outputs: ["src/content/giftGuidePicks/kids.json"],
    refresh: "node scripts/kids-theme-moves.mjs (after editing scripts/giftGuideKidsThemeMoves1124.mjs; theme-guide-import.mjs runs it too)",
    refreshedBy: "by the committer when a Kids pick moves to its themed guide (content, not a count)",
    checkedBy: "src/test/giftGuideKidsThemeRow1124.test.tsx (the Kids chunk equals kids1121Picks(); every live move off Kids and on its theme page)",
  },
  {
    id: "gift-guide-sweep-1201",
    script: "scripts/gift-guide-sweep-1201.mjs",
    outputs: ["src/content/giftGuidePicks/her.json", "src/content/giftGuidePicks/him.json", "src/content/giftGuidePicks/25-days-sponsors.json"],
    refresh: "node scripts/gift-guide-sweep-1201.mjs (after editing scripts/giftGuidePrices1201.mjs or scripts/giftGuideSoldOut1201.mjs: a price read, or a sold-out pick back in stock); rewrites Her, Him, Kids, every theme chunk and the 25 Days sponsors prices",
    refreshedBy: "by the committer when a price or sold-out line changes (content, not a count)",
    checkedBy: "src/test/giftGuideSoldOut1201.test.ts (every listed price on every live chunk and builder; no hidden link on any live chunk; each hidden row still in its builder's rows)",
  },
  {
    id: "gift-guide-standard-1120",
    script: "scripts/gift-guide-standard-1120-build.mjs",
    outputs: ["scripts/gift-guide-standard-1120.json"],
    refresh: "node scripts/gift-guide-standard-1120-build.mjs (reads the verified plan ~/.lh-shots/gg-standard-wf/APPLY-PLAN.json plus the owner's overlay in the script; not in CI)",
    refreshedBy: "by the committer when the owner changes a keep or a cut (content, not a count), then scripts/gift-guide-picks.mjs",
    checkedBy: "src/test/giftGuideStandard1120.test.ts + scripts/check-gift-guide-standard.mjs (each planned guide against its page)",
  },
  {
    id: "gift-guide-deals",
    script: "scripts/gift-guide-deals.mjs",
    outputs: ["src/content/giftGuideDeals.json"],
    refresh: "node scripts/gift-guide-deals.mjs (reads the checked deals in scripts/gift-guide-deals-1121.json and the photo cutouts list scripts/gift-guide-deals-cutouts.json, made by scripts/gift-guide-deals-cutouts.py)",
    refreshedBy: "by the committer when a deal is re-checked, added or dropped (content, not a count); the page hides ended deals itself",
    checkedBy: "src/test/giftGuideDeals1119.test.tsx (three day sections, 2 per brand, no price, affiliate hosts, Amazon tag, auto-hide, starts label, feature window, retitle)",
  },
  {
    id: "gift-guide-earn-rank",
    script: "scripts/gift-guide-earn-rank.mjs",
    outputs: ["src/content/giftGuideEarnRank.json"],
    refresh: "node scripts/gift-guide-earn-rank.mjs (prod analytics_events_real gift_out_click, last 14 days, read-only)",
    refreshedBy: "by hand weekly (lead 11-21; no cron): the file carries its own generated day; an old file only means an older click order, never a wrong price",
    checkedBy: "src/test/giftGuideEarnOrder1121.test.tsx (rank rules, query shape, clicked picks first inside their own price section)",
  },
  {
    id: "gift-guide-sponsor-logos",
    script: "scripts/gift-guide-sponsor-logos.mjs",
    outputs: ["src/content/giftGuideSponsorLogos.json"],
    refresh: "node scripts/gift-guide-sponsor-logos.mjs (reads the lineup in src/content/sponsorPage.ts and the lead's ~/Desktop/25 Days Logos; writes public/gift-guides/sponsors/*.webp; not in CI)",
    refreshedBy: "by the committer after the lineup or a logo changes, and after scripts/gift-guide-picks.mjs (the guide spots come from its chunks)",
    checkedBy: "src/test/giftGuideTrain1120b.test.ts (every lineup sponsor listed once, logo files exist, no giveaway day, links internal or https)",
  },
  {
    id: "25days-tracker-snapshot",
    script: "scripts/check-25days-lineup.mjs",
    outputs: ["src/test/fixtures/25days-tracker-snapshot.json"],
    refresh: "npx tsx scripts/check-25days-lineup.mjs --snapshot --tracker ~/Desktop/Louisiana\\ Helpr\\ Tracker/data/sponsors.js (reads the owner's Desktop tracker; not in CI)",
    refreshedBy: "by the committer in the same commit as every lineup sync (with --print pasted into sponsorPage.ts lineup.days)",
    checkedBy: "src/test/sponsorLineupSync1130.test.tsx (sponsorPage.ts lineup.days equals the snapshot day by day)",
  },
  {
    id: "gift-guide-small-biz",
    script: "scripts/gift-guide-small-biz.mjs",
    outputs: ["src/content/giftGuideSmallBiz.json"],
    refresh: "node scripts/gift-guide-small-biz.mjs (reads the lead's checked sponsors, ~/Desktop/Gift-guide-picks/_small-biz-saturday-1119.json and small-biz-logos/; not in CI)",
    refreshedBy: "by the committer when the lead hands over new or changed small-business sponsors (content, not a count)",
    checkedBy: "src/test/giftGuideSmallBiz1120.test.tsx (no giveaway day or wording, no price, every link https, categories in order, feature window, retitle)",
  },
  {
    id: "go-links",
    script: "scripts/go-links.mjs",
    outputs: ["src/content/goLinks.json", "src/content/goLinks.mjs"],
    refresh: "node scripts/go-links.mjs add <slug> <url> [label] | --from-picks | sync (edits the /go/ short-link map; content, not a count)",
    refreshedBy: "by the committer when a short link is added (owner 11-18)",
    checkedBy: "src/test/goLinks.test.ts (goLinks.mjs equals goLinks.json; no Amazon target; allowlisted hosts; slug format)",
  },
];

/**
 * Committed files whose currency is proven on every push by their OWN
 * two-way guard (an entry that no longer reproduces fails). Their timestamp is
 * not a freshness signal, so the age rule skips them.
 */
export const TWO_WAY = {
  "src/test/vacuity.baseline.json": "scripts/vacuity/index.mjs ratchet (stale entry fails)",
  "src/test/controlInteractionLedger.json": "src/test/controlInteractionSameness.test.ts (no-longer-a-violation fails)",
  "docs/audit/loading-states/baseline.json": "scripts/check-loading-state-shape.mjs (entry that no longer breaches fails)",
  "scripts/stated-counts-baseline.json": "scripts/check-stated-counts.mjs (an entry nothing matches fails; a new undated count fails)",
  "scripts/ci/performance-advisor-baseline.json": "scripts/check-performance-advisor.mjs, nightly in db-drift-detect.yml (a code-driven class below its count fails; an unused_index name a migration dropped fails in src/test/performanceAdvisorBaseline.test.ts; Q1321, Q1816)",
};

/**
 * Dated RECORDS, not living numbers: a one-off before/after probe kept as
 * evidence for a specific fix. They are allowed to be old because they claim
 * nothing about today — each carries its own timestamp. A living inventory may
 * never be parked here to escape a check.
 */
export const HISTORICAL = {
  "docs/audit/loading-states/skel-probe/measurements.json": "before-state of the 2026-09-22 skeleton fix (Q-loading-states), kept as its red-before evidence",
  "docs/audit/loading-states/skel-probe-after/measurements.json": "after-state of the same fix, kept as its green-after evidence",
  "scripts/gift-guide-go-clicks.json": "go-link clicks per /go/<slug> for the 7 days before 2026-11-20 (read-only SQL on prod analytics_events, event go_link_click), read by scripts/gift-guide-picks.mjs for the landing's Top 10 This Week; a dated record, re-measured by hand before a train",
  "scripts/gift-guide-cc-placements-1120.json": "the big batch 1120's picks for the joined Creator Connections campaigns the 1119e placements left out (best 1-3 per campaign, chosen 2026-11-20 from ~/Desktop/Gift-guide-picks/_amazon-cc-campaigns-1119.json); a dated record the importer reads",
  "scripts/gift-guide-popularity.json": "the gift guides' placement order for the 1119e sort train: Vercel Web Analytics pageviews per /gift-guides/<slug> (production, 2026-11-05..2026-11-20 UTC, read 2026-11-19 by the lead's agent through the Vercel MCP aggregate_pageviews) plus the lead's search-demand order; a dated record the importer reads, re-measured by hand when the order is refreshed",
};

/**
 * Scripts that write files which are NOT committed inventories — each with the
 * reason. A script that starts writing a committed file must move out of here.
 */
export const WRITES_NOT_COMMITTED = {
  "scripts/ota/build-ota.mjs": "OTA release (docs/OTA_UPDATES.md): a signed release artifact (public/ota/ios/manifest.json + files/<sha256>), written only when someone deliberately publishes an app update with the release key; not an inventory, and CI must never regenerate it (it has no signing key and a re-run would publish a new bundle)",
  "scripts/gift-guide-shopmy-cdn.mjs": "the checked ShopMy S3 -> static.shopmy.us photo map, _shopmy-cdn-photos.json in the lead's picks folder (~/Desktop/Gift-guide-picks, outside the repo); scripts/gift-guide-picks.mjs reads it; never a repo file",
  "scripts/ci/guide-only.mjs": "guide fast lane (2026-11-20): guide_only=true|false to $GITHUB_OUTPUT in vitest.yml / e2e-happy-path.yml / mobile-viewports.yml (a step output, never a repo file)",
  "scripts/ci/previous-refresh-pr-red.mjs":"Q2395: red=/message= lines to $GITHUB_OUTPUT in scoreboard.yml's land job (a step output, never a repo file)",
  "scripts/e2e/declutterPayoutProof.mjs": "the proof run's state JSON (--state, $RUNNER_TEMP in declutter-payout-proof.yml, uploaded as the run's artifact) and its $GITHUB_STEP_SUMMARY table; never a repo file",
  "scripts/rotate-review-demo-password.mjs": "Q1790: a 0600 backup of the new App Review demo password to ~/.lh-backups/review-demo-password-<date>.txt (outside the repo); never a repo file",
  "scripts/ci/seal-evidence.mjs": "SEC-01: the encrypted evidence file and its count, under RUNNER_TEMP for .github/actions/safe-evidence (or a folder named on the command line when opening one); never a repo file",
  "scripts/lib/mintedSessions.mjs": "SEC-02: one 0600 record per minted test session under ~/.lh-locks/minted-sessions, deleted when the run signs it out; outside the repo",
  "scripts/lib/freshCheckout.mjs": "an LH_STALE_CHECKOUT_OK override appends one line to ~/.lh-hygiene/stale-checkout-runs.log (or LH_HYGIENE_DIR), outside the repo, an audit trail of overrides; never a repo file",
  "scripts/stripe-tax-probe.mjs": "the TEST-mode tax probe's findings to $GITHUB_STEP_SUMMARY in stripe-tax-probe.yml (a CI job summary, never a repo file)",
  "scripts/land-queue.mjs": "the land queue's decision lines to $GITHUB_STEP_SUMMARY in land-queue.yml (a CI job summary, never a repo file)",
  "scripts/prune-stale-branches.mjs": "Q915: UNLANDED-branch table to $GITHUB_STEP_SUMMARY in branch-prune.yml (a CI job summary, never a repo file)",
  "scripts/prune-stale-claims.mjs": "stale claim/* decisions to $GITHUB_STEP_SUMMARY in branch-prune.yml (a CI job summary, never a repo file)",
  "scripts/stranded-work.mjs": "Q1146: --report JSON to ~/.lh-hygiene/stranded.json (outside the repo; written by .claude/hooks/git-hygiene.sh, read by session-start.sh), never a repo file",
  "scripts/lib/openItemMerge.mjs": "land.sh only: resolves a docs/OPEN.md or archive rebase conflict item by item, mid-rebase; the result is the replayed commit's own content, and the refresh that follows regenerates every generated block in it",
  "scripts/lib/landRebaseResolve.mjs": "land.sh only, mid-rebase: writes the resolved docs/OPEN.md, archive, generated file (main's copy, regenerated after the rebase) or count constant into the replayed commit, and the git-internal record .git/land-recount.json; not an inventory with output to re-derive",
  "scripts/lib/landPostMergeReset.mjs": "land.sh only, after the rebase: puts the postMerge outputs (whole-tree totals) back to origin/main's bytes, and in docs/OPEN.md only their generated blocks, so a landing never carries them; staleness-watch.yml regenerates them on main",
  "scripts/lib/landRecount.mjs": "land.sh only, after the rebase: writes the value an exact-count guard measured into that guard's constant, which land.sh commits with the refresh; the guard itself checks the number",
  "scripts/storage-backup.mjs": "Q147: downloaded storage files + manifest.json into the db-backup runner's out/storage (encrypted into the CI artifact, never a repo file)",
  "scripts/photo-location-clean.mjs": "SEC-03: with --apply, a private copy of each original photo and cleaned.jsonl in --backup-dir (refused inside a git checkout); never a repo file",
  "scripts/backup-coverage.mjs": "#2668: prod row counts (counts-before.json / counts-after.json) on the db-backup runner, read by its verify step; never a repo file",
  "scripts/rollback/rollback.mjs": "timing log to ~/.lh-rollback/timing.jsonl (outside the repo); in a LIVE migration rollback only, the new revert migration it stamps, which the operator commits (docs/RUNBOOK-rollback.md)",
  "scripts/audit-capture.mjs": "screenshots to ~/lh-audit-shots",
  "scripts/open-assign-numbers.mjs": "one-shot fix-up run by land.sh after the rebase: gives each Q?<tag> placeholder item in docs/OPEN.md and the archives the next free number, and land.sh commits that. Not an inventory with output to re-derive; a placeholder left behind reads as an unnumbered line to openUnnumberedRatchet.test.ts",
  "scripts/open-renumber.mjs": "one-shot fix-up run by land.sh after the rebase: renames the branch's copy of a Q number that origin/main already uses, in docs/OPEN.md and the archives, and land.sh commits that. Not an inventory with output to re-derive; a duplicate left behind is caught by duplicateIds in queueItemsNameTheirGuard.test.ts",
  "scripts/load/load-test.mjs": "Q60: per-run JSON (run-<runId>.json) to --out, default ~/.lh-shots/q60 (outside the repo)",
  "scripts/open-done-when.mjs": "--out report (/tmp/done-when.md in open-done-when.yml, the nightly-red issue body), never a repo file",
  "scripts/prod-deploy.mjs": "action/sha/deployment to $GITHUB_OUTPUT in prod-deploy.yml (a CI step output, never a repo file)",
  "scripts/rollback/drill-web.mjs": "current/restored/timings to $GITHUB_OUTPUT in rollback-drill.yml (a CI step output, never a repo file)",
  "scripts/audit/a11y-engine-diff.mjs": "report to --out path",
  "scripts/audit/press-every-control.mjs": "results to test-results/ (CI artifact)",
  "scripts/audit/measure-page-settle.mjs": "Q169 audit table to ~/.lh-shots/cls (evidence outside the repo); the CI budget is e2e/prod-audit/page-settle.spec.ts",
  "scripts/audit/rail-overlap-probe.mjs": "test-results/rail-probe",
  "scripts/perf/measure-load.mjs": "Q178 load timings to ~/.lh-shots/q178 (evidence outside the repo); the CI budget is scripts/perf/critical-path.mjs --check",
  "scripts/perf/inp-lab.mjs": "Q1157 INP lab medians as inp-<label>.json to ~/.lh-shots/perf (evidence outside the repo, --out overrides); nothing committed",
  "scripts/perf/cwv-lab.mjs":"Q1157/Q1158 Web Vitals lab tables, filmstrips and screenshots to ~/.lh-shots/perf (evidence outside the repo) and a throwaway TLS certificate in the OS temp dir; the CI budget is e2e/web-vitals/first-screens.spec.ts",
  "scripts/audit/walk-every-control.mjs": "~/.lh-shots/lh-audit",
  "scripts/audit/prune-loading-baseline.mjs": "a SHRINK of a TWO_WAY baseline, not a generator: deletes only the docs/audit/loading-states/baseline.json `allow` entries a fresh measurement shows fixed (the check's own staleEntries rule), run by loading-states-refresh.yml's land job on the bot branch (Q1695)",
  "scripts/audit/measurement-from-log.mjs": "a TRANSPORT, not a generator: rebuilds the loading-states EVIDENCE output (docs/audit/loading-states/measurements.json, produced by measure-loading-states.mjs) byte-for-byte from a loading-states-refresh branch run's log, sha256-checked, for a session that cannot reach the artifact host (#1773)",
  "scripts/build-og-shell.mjs": "dist/ (build output)",
  "scripts/inline-shell-css.mjs": "dist/index.html (build output: the landing shell's own CSS inlined in its head, Q2705)",
  "scripts/prerender-static-pages.mjs": "scripts/generated/static-pages.js (gitignored build output, like og-shell.js; api/share.ts imports it)",
  "scripts/canary/shared-accounts-busy.mjs": "GITHUB_OUTPUT only (the Q61 canary's stand-down verdict)",
  "scripts/e2e/wait-shared-accounts.mjs": "GITHUB_OUTPUT only (superseded=true when a newer push took over vacuity.yml's browser legs), never a repo file",
  "scripts/vacuity/scope.mjs": "Q551: GITHUB_OUTPUT only (vacuity.yml's `scope` job: have_e2e / e2e_count / unit_count), never a repo file",
  "scripts/check-changed.mjs": "docs/audit/prepush-skips.log (untracked local log)",
  "scripts/check-gitleaksignore.mjs": "redacted gitleaks report to an os.tmpdir() dir, deleted before exit",
  "scripts/check-vercel-usage.mjs": "CI report + GITHUB_OUTPUT",
  "scripts/check-analytics-freshness.mjs": "GITHUB_STEP_SUMMARY only (Q72 daily check in quota-monitor.yml)",
  "scripts/check-quota-usage.mjs": "GITHUB_STEP_SUMMARY only (Q63 daily check in quota-monitor.yml)",
  "scripts/check-stripe-balance.mjs": "GITHUB_STEP_SUMMARY only (Q3 daily check in quota-monitor.yml)",
  "scripts/db-saturation-check.mjs": "GITHUB_STEP_SUMMARY only (Q53 hourly check in prod-errors.yml)",
  "scripts/e2e/ownRunJobs.mjs": "appends job ids to $SWEEP_OWN_JOB_IDS_FILE (journey-own-jobs.txt in the CI workspace, read by the same job's teardown sweep); a no-op when unset, never a repo file",
  "scripts/e2e/request-budget.mjs": "request-budget/summary.json (gitignored, per CI run) + GITHUB_STEP_SUMMARY (Q104)",
  "scripts/gate.mjs": "~/.lh-gate/last.json — per-machine record of the last local gate, read by the scoreboard's gate row",
  "scripts/gateLock.mjs": "lock file",
  "scripts/caption-appstore-screenshots.mjs": "binary App Store pictures in fastlane/screenshots/en-US from raw frames shot by hand (FTU-1567); an asset made on purpose, not an inventory CI can re-derive; src/test/appStoreShotsAreCaptioned.test.ts guards the committed set",
  "scripts/generate-ios-icons.mjs": "binary app icons from the source artwork; ios-icon-sync.yml",
  "scripts/measure-back-control-hover.mjs": "--out measurement dir",
  "scripts/morning-page.mjs": "docs/morning/<date>.md, a DATED daily record that claims only its own date (Q67); morning-page.yml publishes it as the job summary + artifact and lands it through an auto-merging refresh PR (Q57, .github/actions/refresh-pr)",
  "scripts/new-migration.mjs": "scaffolds a new migration (authored, not generated)",
  "scripts/new-repro.mjs": "scaffolds a new repro spec (authored, not generated)",
  "scripts/prerender.mjs": "dist/ (build output)",
  "scripts/probe-state-matrix.mjs": "~/lh-audit-shots",
  "scripts/probes/messages-inbox-states.drive.mjs": "test-results/",
  "scripts/probes/messages-inbox-states.prod.mjs": "test-results/ ledger",
  "scripts/probes/mint-funded-seed-jobs.prod.mjs": "--out fixture ledger",
  "scripts/prod-errors-check.mjs": "CI report + GITHUB_OUTPUT",
  "scripts/prune-git-hygiene.mjs": "~/.lh-hygiene log",
  "scripts/state-review.mjs": "~/.lh-shots/lh-state-review",
  "scripts/storage-orphan-sweep.mjs": "sweep log",
  "scripts/expiry-check.mjs": "expiry-report.md (CI step summary) + GITHUB_OUTPUT",
  "scripts/supabase-usage-check.mjs": "CI report + GITHUB_OUTPUT",
  "scripts/sync-ios-metadata.mjs": "native project files during sync:ios; verified by verify-ios-metadata.sh",
  "scripts/typecheck-edge.mjs": "temporary canary file, deleted after the probe",
  "scripts/uptime-check.mjs": "CI report + GITHUB_OUTPUT",
  "scripts/vacuity/run.mjs": "temporarily mutates a guarded file and restores it",
  "scripts/verify-functions-deployed.mjs": "--lost-file for the deploy retry",
  "scripts/lib/edgeBuildStamp.mjs": "writeStamp rewrites supabase/functions/_shared/buildStamp.ts's BUILD_STAMP line inside the functions-deploy.yml runner only, right before a deploy; the committed file keeps the placeholder (src/test/edgeBuildStamp.test.ts asserts it)",
  "scripts/check-edge-build-stamps.mjs": "--mismatch-file for the functions-deploy.yml redeploy loop",
  "scripts/check-storage-refs.mjs": "--json report, uploaded as a restore-reconcile.yml artifact",
  "scripts/check-stripe-restore-drift.mjs": "--json report, uploaded as a restore-reconcile.yml artifact",
  "scripts/check-generated-current.mjs": "restores generator outputs after each comparison",
  "scripts/any-baseline.mjs": "rewrites scripts/any-baseline.json only on --write, which refuses to raise any entry (two-way guard: src/test/anyRatchet.test.ts)",
  "scripts/lib/queueAllocator.mjs": "the reservation ledger under ~/.lh-tools only, outside the repo (queue-count --reserve <lane> <n>)",
  "scripts/check-fixes-update-their-items.mjs": "GITHUB_STEP_SUMMARY only (Q1150: land.sh and the test.yml job print which named open items a landing left untouched)",
  "scripts/check-sensitive-review.mjs": "GITHUB_STEP_SUMMARY; `record` appends a hand-recorded review to docs/reviews/sensitive-reviews.jsonl (authored log, not generated; Q9)",
  "scripts/session-worktree.mjs": "creates ~/.lh-wt/session-<id> and <git-common-dir>/lh-sessions/<id>, logs overrides to ~/.lh-hygiene (Q47/Q18), nothing committed",
  "scripts/component-size-baseline.mjs": "rewrites scripts/component-size-baseline.json only on --write, which refuses to raise or add any entry (two-way guard: src/test/componentSizeRatchet.test.ts)",
  "scripts/check-stated-counts.mjs": "rewrites scripts/stated-counts-baseline.json only on --write-baseline, which refuses to grow it",
};

const WRITE_RE = /\b(writeFileSync|appendFileSync|writeFile)\s*\(/;

function walk(dir, out = []) {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(mjs|cjs|js)$/.test(e)) out.push(p);
  }
  return out;
}

/** Scan 1: every script that writes a file. */
export function discoverWriters() {
  return walk(join(REPO, "scripts"))
    .filter((p) => WRITE_RE.test(readFileSync(p, "utf8")))
    .map((p) => relative(REPO, p))
    .sort();
}

const git = (...a) => execFileSync("git", a, { cwd: REPO, encoding: "utf8", maxBuffer: 1 << 26 });

/** Scan 2: every committed file that declares itself generated. */
export function discoverDeclaredGenerated() {
  const files = git("ls-files", "--", "docs", "public", "src/test", "e2e", "scripts").split("\n").filter(Boolean)
    .filter((f) => /\.(md|json|xml|txt|html)$/.test(f));
  const out = [];
  for (const f of files) {
    let text;
    try { text = readFileSync(join(REPO, f), "utf8"); } catch { continue; }
    const head = text.split("\n").slice(0, 12).join("\n");
    if (/do not hand-edit/i.test(head) || /GENERATED (FILE|by)/.test(head) || text.includes("<!-- generated:")) out.push(f);
  }
  return out.sort();
}

export function registeredOutputs() {
  return new Set([...GENERATED, ...EVIDENCE].flatMap((g) => g.outputs));
}

/** Coverage of the three scans, both directions. Returns problem strings. */
export function coverageProblems({ writers = discoverWriters(), declared = discoverDeclaredGenerated(), evidence = listEvidence().map((e) => e.file) } = {}) {
  const problems = [];
  const genScripts = new Set([...GENERATED, ...EVIDENCE].map((g) => g.script));
  for (const w of writers) {
    if (!genScripts.has(w) && !(w in WRITES_NOT_COMMITTED)) {
      problems.push(`${w} writes files but is in no registry — register it in GENERATED/EVIDENCE (it writes a committed inventory) or WRITES_NOT_COMMITTED (with the reason) in scripts/check-generated-current.mjs`);
    }
  }
  for (const w of Object.keys(WRITES_NOT_COMMITTED)) {
    if (!writers.includes(w)) problems.push(`WRITES_NOT_COMMITTED entry ${w} no longer writes a file (or is gone) — remove it`);
  }
  for (const g of [...GENERATED, ...EVIDENCE]) {
    if (!existsSync(join(REPO, g.script))) problems.push(`${g.id}: generator ${g.script} does not exist — update the registry`);
    for (const o of g.outputs) if (!existsSync(join(REPO, o)) && !g.mayBeAbsent?.includes(o)) problems.push(`${g.id}: output ${o} does not exist — update the registry`);
  }
  const outs = registeredOutputs();
  for (const f of declared) {
    if (!outs.has(f)) problems.push(`${f} declares itself generated but no registry entry produces it — register its generator`);
  }
  for (const f of evidence) {
    if (!outs.has(f) && !(f in TWO_WAY) && !(f in HISTORICAL)) problems.push(`${f} carries a measurement timestamp but is in no registry (GENERATED, EVIDENCE, TWO_WAY or HISTORICAL)`);
  }
  for (const f of [...Object.keys(TWO_WAY), ...Object.keys(HISTORICAL)]) if (!existsSync(join(REPO, f))) problems.push(`registry entry ${f} does not exist — remove it`);
  return problems;
}

export function normalise(text, volatile = []) {
  if (!volatile.length) return text;
  return text.split("\n").map((l) => (volatile.some((re) => re.test(l)) ? "<volatile>" : l)).join("\n");
}

/** First differing line, for a readable failure. */
export function firstDiff(a, b) {
  const A = a.split("\n");
  const B = b.split("\n");
  for (let i = 0; i < Math.max(A.length, B.length); i++) {
    if (A[i] !== B[i]) return { line: i + 1, committed: A[i] ?? "<end of file>", regenerated: B[i] ?? "<end of file>" };
  }
  return null;
}

/**
 * A non-zero exit is failure unless the generator opted in with
 * allowNonZeroExit AND actually rewrote an output. A crash (e.g. a missing
 * `typescript` in a tree without node_modules) also exits 1 but writes
 * nothing, and was once read as "unchanged" (2026-09-27, vacuity-report).
 * Every opted-in generator stamps a volatile `generated` time, so a real
 * write always changes the bytes.
 */
export function generatorFailed(g, run, before, after) {
  if (run.status === 0) return false;
  if (!g.allowNonZeroExit) return true;
  return after.every((text, k) => text === before[k]);
}

/**
 * Run one generator, compare, and RESTORE the committed bytes whatever
 * happens, so running the check never edits the working tree.
 */
export function checkGenerator(g) {
  const saved = new Map(g.outputs.map((o) => [o, existsSync(join(REPO, o)) ? readFileSync(join(REPO, o), "utf8") : null]));
  let produced;
  let run;
  try {
    run = spawnSync(g.cmd[0], g.cmd.slice(1), { cwd: REPO, encoding: "utf8", maxBuffer: 1 << 26 });
    produced = new Map(g.outputs.map((o) => [o, existsSync(join(REPO, o)) ? readFileSync(join(REPO, o), "utf8") : null]));
  } finally {
    for (const [o, text] of saved) {
      const p = join(REPO, o);
      if (text === null) rmSync(p, { force: true }); else writeFileSync(p, text); // force: an absent file is already the wanted state
    }
  }
  const refresh = g.cmd.join(" ");
  if (generatorFailed(g, run, g.outputs.map((o) => saved.get(o)), g.outputs.map((o) => produced.get(o)))) {
    return [`${g.id}: generator failed (exit ${run.status}) — ${refresh}\n${(run.stderr || run.stdout || "").trim().split("\n").slice(-5).join("\n")}`];
  }
  const problems = [];
  for (const o of g.outputs) {
    const before = saved.get(o);
    const after = produced.get(o);
    if (after === null && before === null && g.mayBeAbsent?.includes(o)) continue;
    if (after === null) { problems.push(`${o}: ${refresh} did not produce it`); continue; }
    if (before === null) { problems.push(`${o}: not committed — run \`${refresh}\` and commit it`); continue; }
    const a = normalise(before, g.volatile);
    const b = normalise(after, g.volatile);
    if (a !== b) {
      const d = firstDiff(a, b);
      problems.push(
        `STALE ${o} — the committed copy differs from what its generator produces now (npm run inventories:refresh regenerates all of them).\n` +
          `    refresh: ${refresh}   (then commit ${o})\n` +
          `    first difference, line ${d.line}:\n      committed:   ${String(d.committed).slice(0, 160)}\n      regenerated: ${String(d.regenerated).slice(0, 160)}`,
      );
    }
  }
  return problems;
}

function printList() {
  console.log("| file | generator | how refreshed | how checked |");
  console.log("|---|---|---|---|");
  for (const g of GENERATED) for (const o of g.outputs) console.log(`| \`${o}\` | \`${g.cmd.join(" ")}\` | by the committer (CI names the command) | regenerate-and-diff, every push + nightly |`);
  for (const g of EVIDENCE) for (const o of g.outputs) console.log(`| \`${o}\` | \`${g.script}\` | ${g.refreshedBy} | ${g.checkedBy} |`);
  for (const [f, how] of Object.entries(TWO_WAY)) console.log(`| \`${f}\` | hand-lowered baseline | when a fix lowers it, same commit | ${how} |`);
}

/** Exit code for "only committed outputs differ" (see the header). */
export const DRIFT_EXIT = 3;

/** True when there are problems and every one is a STALE output: drift, not a crash or a registry gap. */
export function isPureDrift(problems) {
  return problems.length > 0 && problems.every((p) => p.startsWith("STALE "));
}

/**
 * Read a checker run's output (every version of this script prints one
 * `::error::<problem>` line per problem) into stale output paths and every
 * other problem.
 */
export function parseCheckOutput(text) {
  const stale = new Set();
  const other = [];
  for (const line of String(text).split("\n")) {
    if (!line.startsWith("::error::")) continue;
    const m = /^::error::STALE (\S+)/.exec(line);
    if (m) stale.add(m[1]);
    else other.push(line.slice("::error::".length));
  }
  return { stale: [...stale].sort(), other };
}

/**
 * The verdict for a PR whose merge ref drifted. `head` and `base` are
 * parseCheckOutput() results for the PR head and its merge base.
 *   - the head has a crash or registry gap of its own: fail, name it;
 *   - the head is current: pass, the drift is a concurrent change on main;
 *   - an output stale at the head but current at the base: the PR's own, fail;
 *   - every stale output was already stale at the base: inherited, pass.
 */
export function attributeDrift(head, base) {
  if (head.other.length) return { ok: false, own: [], inherited: [], other: head.other };
  const own = head.stale.filter((o) => !base.stale.includes(o));
  const inherited = head.stale.filter((o) => base.stale.includes(o));
  return { ok: own.length === 0, own, inherited, other: [] };
}

/** Run THAT commit's own checker in a throwaway worktree outside the repo. */
function checkAtCommit(sha) {
  const dir = mkdtempSync(join(tmpdir(), "lh-generated-"));
  const tree = join(dir, "tree");
  git("worktree", "add", "--detach", "--quiet", tree, sha);
  try {
    if (existsSync(join(REPO, "node_modules"))) symlinkSync(join(REPO, "node_modules"), join(tree, "node_modules"));
    const run = spawnSync("node", ["scripts/check-generated-current.mjs", "--skip-post-merge"], { cwd: tree, encoding: "utf8", maxBuffer: 1 << 26 });
    const parsed = parseCheckOutput(`${run.stdout}\n${run.stderr}`);
    if (run.status !== 0 && !parsed.stale.length && !parsed.other.length) {
      parsed.other.push(`checker at ${sha} exited ${run.status} without naming a problem: ${(run.stderr || run.stdout || "").trim().split("\n").slice(-3).join(" | ")}`);
    }
    return parsed;
  } finally {
    try { git("worktree", "remove", "--force", tree); } catch { /* the rm below still clears it */ }
    rmSync(dir, { recursive: true, force: true });
  }
}

function attributeMain(argv) {
  const arg = (k) => { const i = argv.indexOf(k); return i >= 0 ? String(argv[i + 1] ?? "") : ""; };
  const head = arg("--head");
  const base = arg("--base");
  if (!/^[0-9a-f]{7,40}$/.test(head) || !/^[0-9a-f]{7,40}$/.test(base)) {
    console.error("::error::--attribute needs --head <sha> --base <merge-base sha>");
    process.exit(1);
  }
  console.log(`attribute: running the PR head's own check (${head.slice(0, 9)})`);
  const h = checkAtCommit(head);
  let b = { stale: [], other: [] };
  if (h.stale.length && !h.other.length) {
    console.log(`attribute: running the merge base's own check (${base.slice(0, 9)})`);
    b = checkAtCommit(base);
  }
  const v = attributeDrift(h, b);
  if (!v.ok) {
    for (const p of v.other) console.error(`::error::at the PR head: ${p}`);
    for (const o of v.own) {
      console.error(
        `::error::STALE ${o} — this PR changed what it is generated from and did not regenerate it ` +
          `(current at the merge base ${base.slice(0, 9)}, stale at the PR head ${head.slice(0, 9)}). ` +
          "Run `npm run inventories:refresh` on the branch and commit (scripts/land.sh does this).",
      );
    }
    process.exit(1);
  }
  const why = v.inherited.length
    ? `stale outputs were already stale at the merge base (${v.inherited.join(", ")}): inherited from main`
    : "inventory is current at the PR head: the drift comes only from commits that reached main after this PR branched";
  console.log(
    `::warning::The merge with current main drifts, but every ${why}. An aggregate count (guards, burn-down, queue score) ` +
      "merges cleanly to the wrong number when two branches change it; staleness-watch.yml regenerates main on the push " +
      "that drifts and lands it as bot/refresh/inventories. Not this PR's to fix.",
  );
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.includes("--list")) return printList();
  if (argv.includes("--attribute")) return attributeMain(argv);
  if (argv.includes("--outputs")) {
    // One path per line: what staleness-watch.yml's Q57 refresh PR may commit.
    for (const o of [...new Set(GENERATED.flatMap((g) => g.outputs))]) console.log(o);
    return;
  }
  const skipPostMerge = argv.includes("--skip-post-merge");
  const active = GENERATED.filter((g) => !(skipPostMerge && g.postMerge));
  if (argv.includes("--fix")) {
    // Regenerate everything IN PLACE (no restore), in dependency order, and say
    // what moved. Never stages anything: the committer reviews and commits.
    // Adding a test moves the burn-down score and the vacuity report, so this
    // is the one command to run before pushing a new guard.
    for (const g of active) {
      const before = g.outputs.map((o) => (existsSync(join(REPO, o)) ? readFileSync(join(REPO, o), "utf8") : ""));
      const run = spawnSync(g.cmd[0], g.cmd.slice(1), { cwd: REPO, encoding: "utf8", maxBuffer: 1 << 26 });
      const afterAll = g.outputs.map((o) => (existsSync(join(REPO, o)) ? readFileSync(join(REPO, o), "utf8") : ""));
      if (generatorFailed(g, run, before, afterAll)) {
        console.error(`✗ ${g.id}: ${g.cmd.join(" ")} exited ${run.status} without rewriting its output\n${(run.stderr || run.stdout || "").trim().split("\n").slice(-5).join("\n")}`);
        process.exitCode = 1;
        continue;
      }
      g.outputs.forEach((o, k) => {
        // An output may legitimately not exist: on the 1st of a month the dated
        // OPEN-done archive has no file until something is archived into it.
        const after = afterAll[k];
        const moved = normalise(before[k], g.volatile) !== normalise(after, g.volatile);
        // Only a volatile line (a timestamp) moved: keep the committed bytes,
        // so a refresh with nothing to say leaves no diff (Q57 refresh PRs).
        if (!moved && before[k] && before[k] !== after) writeFileSync(join(REPO, o), before[k]);
        console.log(`${moved ? "↻ regenerated" : "  unchanged  "} ${o}`);
      });
    }
    return;
  }
  const i = argv.indexOf("--only");
  const only = i >= 0 ? new Set(argv[i + 1].split(",")) : null;

  const problems = only ? [] : coverageProblems();
  const selected = active.filter((g) => !only || only.has(g.id));
  for (const g of selected) {
    const p = checkGenerator(g);
    console.log(`${p.length ? "✗" : "✓"} ${g.id.padEnd(15)} ${g.outputs.join(", ")}`);
    problems.push(...p);
  }
  console.log(
    `generated-current: ${selected.length} CI generator(s) re-run, ${EVIDENCE.length} browser/prod evidence generator(s) registered, ` +
      `${Object.keys(TWO_WAY).length} two-way baseline(s), ${Object.keys(WRITES_NOT_COMMITTED).length} non-inventory writer(s) classified.`,
  );
  if (!only && GENERATED.length < 7) problems.push(`only ${GENERATED.length} generators registered — the registry shrank; floor is 7`);
  if (problems.length) {
    for (const p of problems) console.error(`::error::${p}`);
    // 3 = drift only (the caller decides whose it is); 1 = anything else.
    process.exit(isPureDrift(problems) ? DRIFT_EXIT : 1);
  }
  console.log("OK: every generated inventory is current.");
}

if (import.meta.url === `file://${process.argv[1]}`) main();
