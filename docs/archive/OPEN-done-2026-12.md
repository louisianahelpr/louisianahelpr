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
