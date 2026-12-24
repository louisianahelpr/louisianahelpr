# Done queue items — archived from docs/OPEN.md (2026-12)

Historical record, not a work list. Every item here was ticked [x] in
docs/OPEN.md and was moved verbatim by `node scripts/archive-done.mjs --write`
(run by `npm run inventories:refresh`; docs/OPEN.md Q16). The queue tools still
read this file with docs/OPEN.md: the score line and next free number
(scripts/queue-count.mjs), the Everything-open block (scripts/scoreboard.mjs)
and src/test/queueItemsNameTheirGuard.test.ts. To REOPEN an item, move its
block back into docs/OPEN.md and untick it (a number in both files fails the
duplicate-number check).

## Archived 2026-12-12 — from "FEEDS — mirrored from the alert ledger, nightly-red issues and the audit bus (node scripts/open-sync-trackers.mjs)"

- [x] **Q2817 MEDIUM declutter_handover_sweep: <id> failed: order_not_paid.** Mirrored 2026-11-16 from alert-ledger row 18d08f75c165 (error_logs: declutter_handover_sweep; `node scripts/ops-alert-ledger.mjs list`) by `scripts/open-sync-trackers.mjs`: find the root cause, fix it, re-run the source's own detector. feed: ledger 18d08f75c165. done-when: sql `SELECT status FROM public.ops_alert_ledger WHERE fingerprint = '18d08f75c165ca1b98b7adeeabf3ab4a'` => closed **2026-12-12 (DEC-608): done-when met, read-only prod SQL: ops_alert_ledger 18d08f75c165... status 'closed', last_seen 2026-11-17 04:06 UTC (the seed porch order 20261117041858 now skips).**

## Archived 2026-12-22 — from "AUDIT FINDINGS — still open, merged into the open list (owner 2026-11-03)"

- [x] **Q2895 MEDIUM Member screens outside /fees, the Terms and Help still say a one-time setup fee applies, though it is retired (owner 2026-12-15, audit V-006).** Branch fix/logo-wordmark-fee-words-1215 removed the words from /fees, the Terms (English and the Spanish summary), the Help Center (English and Spanish) and the support AI's knowledge. Still saying it while platform_settings.onboarding_fee_cents is 0 (the fee hook then answers null, and these fall back to their no-amount wording): Shops' open-a-shop intro (sed.introPayoutsFeeNoAmount, ShopOpenIntro.tsx, shown to every member who never paid it), the shop order sheet and custom order form ("Sales tax and any one-time setup fee are added at checkout", sho.sheet.taxSetupAdded; ShopCustomOrderForm.tsx), the shop totals' "any one-time account setup fee" (enShopsBrowse.ts shb.*SetupMaybe and the line before it) and the dispute dialog's poster refund bullet ("a first job's one-time setup fee, aren't refunded", jw.dispute.posterRefundBullet and its sibling). Done when each of these says nothing about a setup fee unless the live setting is above 0, English and Spanish, with a guard that renders each with the fee at 0. _(built 2026-12-21, audit V-006: every surface named here plus the refund request screens; guard retiredSetupFeeStaysOutOfWords.test.ts + the rendered fee-0 cases it lists)_

## Archived 2026-12-24 — from "AUDIT FINDINGS — still open, merged into the open list (owner 2026-11-03)"

- [x] **Q?close-x MEDIUM The Close X of a tall job sheet scrolls away with its content.** e2e-journeys 51059397757 (2026-12-22, apply-sheet.spec.ts step 4 "the close X is reachable"): after scrolling down to the note box the X is off the top of the sheet. Code read: `DialogPrimitive.Close` in src/components/ui/dialog.tsx is `absolute` inside `DialogContent`, and that element is itself the scroller, so every tall shared dialog behaves this way. FIXED 2026-12-23: src/components/ui/PopupCorner.tsx holds the X and the icons beside it on a zero-size sticky point and covers scrolled text behind them; bottom SheetContent (src/components/ui/sheet.tsx) had the same defect and uses it too. The scroller itself did not change. Measured in Chrome at 320, 375 and 1440 wide: the X keeps its resting y at rest, mid scroll and at the end (375: y=73 throughout; before, 307px of scroll moved it to y=-234). Not measured: WebKit, and the e2e spec itself (no Playwright browsers on this Mac), so the next e2e-journeys run is its first run on this fix. Not loosened. Guard: src/test/popupCornerStaysPut.test.tsx.
