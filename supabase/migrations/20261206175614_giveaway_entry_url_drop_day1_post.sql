-- 25 Days of Louisiana Giveaways: the /25days "Entry details on our Facebook page" button opened the Day 1 post
-- (FTU-1086, FTU-1466, first-time user audit 12-03). sponsor_settings.entry_url (20261119200128) was set once, on 11-23,
-- to the Day 1 post, whose entries closed Tue Dec 1. Each day now has its own post, which goes up the evening before,
-- and /admin/sponsors has no field for this link, so it never moved: the page's main button and every "Enter today's"
-- reminder push (link /25days) sent people to a closed giveaway. Read live 2026-12-06: still the Day 1 post.
-- Fix: clear that one stale link. With entry_url NULL, giveaway_entry_url() answers NULL and the button opens the
-- Facebook Page (src/content/sponsorPage.ts links.facebookPage), whose Featured section the owner moves to the new
-- day's post every evening. The UPDATE matches only the Day 1 post's exact URL, so a link someone sets later keeps
-- its value and a replay changes nothing. The button words stay the owner's.
-- MONEY: none. AUTHZ: none (data only; sponsor_settings has no client privilege). REPLAY-SAFE: guarded UPDATE.
-- Proof: src/test/pglite/giveawayReminders.pglite.mjs (ENTRY_MIGRATION=skip is RED).

UPDATE public.sponsor_settings
   SET entry_url = NULL,
       updated_at = now()
 WHERE entry_url = 'https://www.facebook.com/louisianahelpr/posts/pfbid02EW399QM48HBogiXnarYJLTQNSFW4dymDm4S5tswJQ53ksWMP6xjqWCfKV7WU8dn5l';
