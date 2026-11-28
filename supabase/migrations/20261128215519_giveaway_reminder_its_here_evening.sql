-- 25 Days of Louisiana Giveaways: the "It's here!" push moves from Tue Dec 1 9:00 AM to 8:15 PM Louisiana time
-- (owner decision 2026-11-28 ~4 PM, pop-up, via the lead: NEW DAILY TIMES).
-- New times: each day's entries close at 7:00 PM; the 8:00 PM post names that day's winner and opens the next day.
-- Day 1 keeps its announced close (Tue Dec 1, 8:00 AM) and its winner is posted Tue Dec 1 at 8:00 PM with Day 2.
-- So nothing is open to enter from 8:00 AM to 8:00 PM on Dec 1, and a 9:00 AM "Enter today's Louisiana giveaway"
-- push would point at a closed giveaway. 8:15 PM is just after the post that opens Day 2; the words still fit.
-- The 6 PM pushes stay (an hour before the 7 PM close), as the lead said.
--
-- Prod read 2026-11-28 (execute_sql, read-only): its_here send_at 2026-12-01 09:00 America/Chicago, updated_at
-- 2026-11-22 03:46:38Z, 0 sends; no reminder has been sent yet.
-- The UPDATE touches the row only while it still holds the 09:00 time, so an owner edit keeps her time and a replay
-- changes nothing. MONEY: none. AUTHZ: none (data only, service_role table). REPLAY-SAFE: guarded UPDATE.
-- Proof: src/test/pglite/giveawayReminders.pglite.mjs and src/test/giveawayReminders.test.tsx.

UPDATE public.giveaway_reminders
   SET send_at = '2026-12-01 20:15:00 America/Chicago',
       updated_at = now()
 WHERE key = 'its_here'
   AND send_at = '2026-12-01 09:00:00 America/Chicago';
