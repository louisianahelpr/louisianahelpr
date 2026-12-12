-- DEC-489 (deep audit 12-03, packet dfix-a-1212): the "Is ... still available?" ask was retired on 11-20
-- (20261120155422 dropped its sweep, its RPC and its table), and no screen reads ?still= any more. Its old bell
-- notices stayed: tapping one opened Selling with nothing to answer. They are removed. Nothing else matches the link
-- (only declutter_free_still_available_sweep, 20261030232231, ever wrote it). Replay-safe: a second run deletes nothing.
-- MONEY: none.
DELETE FROM public.notifications WHERE link LIKE '/declutter?tab=selling&still=%';
