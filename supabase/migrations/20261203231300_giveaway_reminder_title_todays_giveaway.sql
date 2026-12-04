-- 25 Days of Louisiana Giveaways reminder pushes: the title says what the push is about (FTU-1574, first-time user
-- audit 12-03). Every seeded row (20261119200128) has the title 'Louisiana Helpr', which iOS already prints above the
-- push as the app name, so the push read "Louisiana Helpr / Louisiana Helpr". Now "Today's giveaway".
-- The UPDATE touches a row only while it still holds the seeded title, so a title the owner set keeps her words and a
-- replay changes nothing. The consent words ("We'll also send a few reminders about local giveaways") are in the app's
-- notification asks (usePermissionRationale.ts, enPushAsk.ts / esPushAsk.ts); the Giveaway reminders switch in Settings
-- stays the opt-out.
-- MONEY: none. AUTHZ: none (data only; public.giveaway_reminders is a service_role table). REPLAY-SAFE: guarded UPDATE.
-- Proof: src/test/pglite/giveawayReminders.pglite.mjs (TITLE_MIGRATION=skip is RED).

UPDATE public.giveaway_reminders
   SET title = 'Today''s giveaway',
       updated_at = now()
 WHERE title = 'Louisiana Helpr';
