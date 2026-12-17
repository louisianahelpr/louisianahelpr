
- 2026-11-18 ~8:50 AM (owner, pop-up): gift guides affiliate disclosure moves to the bottom of /gift-guides (small muted line), not the top. Owner chose this after being told FTC 16 CFR Part 255 guidance says bottom-only notices are unlikely to be seen and affiliate programs can drop non-compliant sites. Gift guides page goes public (no ?preview=1); each guide gets a #hash link for Pinterest pins.

## Jobs fee model (recorded 2026-12-16 from the 10-25 commit and the 11-01 pop-up; audit JOB-121)
- 2026-10-25 (owner): the Helpr's jobs fee is 10% + $0.70 on jobs funded from then on (was 5% + $0.70 from 10-15); the poster pays the job price. HELPR_FLAT_FEE_PERCENT = 10 in src/lib/helprFlatFee.ts and supabase/functions/_shared/helprFlatFee.ts (commit 29c5180cbd "feat(fees): Helpr fee is 10% + 70c on new jobs, and members never see a fee"). A job keeps the percent stamped at its funding.
- 2026-11-01 (owner, pop-up, relayed by the lead; archived OPEN Q2082): KEEP HELPR PAYS. The poster-pays switch jobs_poster_fee (poster 5% + $0.70, Helpr keeps 100%; posterJobFee.ts) stays OFF; nothing to build. posterJobFee.ts is marked PARKED.

## Setup fee retired: words removed (2026-12-15 ~7:45 PM, owner pop-up; audit V-006)
- 2026-12-15 ~7:45 PM (owner, pop-up): "It's gone, fix the words." The one-time account setup fee is retired: platform_settings.onboarding_fee_cents is 0 and nothing has been charged since 10-30. The words that still promised it are removed: the /fees line ("A small one-time setup fee applies to your first paid job."), its search-page and AI site-map copies, every Terms mention (short version, Fee model row and its "Total platform take", the setup-fee row, the ID-check, Declutter, free-item, Add-a-Helpr and Job posters sentences) in English and in the Spanish summary, and the Help Center answers and steps (English and Spanish), with the support AI's knowledge regenerated. The charging code and the 0 setting are unchanged. This supersedes the setup-fee parts of "ID check + $2 setup fee" below. Guards src/test/termsStripe1099AndSetupFee.test.ts, src/test/feeAmountsFromCheckout.test.tsx, src/test/feesAndSafetyPages.test.tsx.

## Header logo: H + "LOUISIANA / Helpr" (2026-12-15 ~7:45 PM, owner pop-up; supersedes Q2042 "H alone everywhere", 2026-11-03)
- 2026-12-15 ~7:45 PM (owner, pop-up, mockup Mockups-1215/logo-options.png): option 3. The header logo is the H with "Helpr" beside it and a small letter-spaced "LOUISIANA" above "Helpr" in the burnt-orange accent, in the site font (Montserrat). It shows wherever the header mark does: the signed-out top bar (computer and phone), the desktop left rail, the phone top bar and the Log in / Sign up cards (HelprMark `emblemOnly lockup`). On phones the H steps down from 40 to 36px (32px below 375px wide) so "Join / Log in" still fits, and below 360px the H stands alone. The words stay on the five-size type scale (LOUISIANA 11px; Helpr 16/20/28px by width). The link's accessible name is "Louisiana Helpr home" ("Inicio de Louisiana Helpr" in Spanish), so it holds the words the logo shows (WCAG 2.5.3, axe label-content-name-mismatch); the words themselves stay the brand name in Spanish. Other places that drew the H alone (footer, dialogs, admin bar, dashboard title bar, Declutter guest panel, PDF letterhead) stay the H alone. Closes audit V-002. Guards src/test/brandMarkIsTheHAlone.test.ts, src/test/phoneNavIcons1122.test.tsx.

## Shops social pages (2026-12-03, owner question, decided by the plan's picks)
- 2026-12-03 (owner asked "Do they also have a place to add social media links so people can follow them"; the lead decided by the build plan's picks under her 12-03 rule "whatever you recommend on all"): Q2 YES. A shop can add Instagram, Facebook and TikTok links (Social pages), shown as small icons under "Find us on". Q3 NO website for now: a shop's own site lets buyers pay off the app, skipping the fee and buyer protection, so there is no website box anywhere. The feature never uses the word "Follow" (the in-app Follow button already exists). Phone numbers, emails and Linktree-style link hubs stay blocked, in the link boxes and in all shop text. This narrows L49 in docs/specs/local-shops-prep.md. Migration supabase/migrations/20261203192627_shops_social_pages.sql; checks src/lib/shops/links.ts and src/test/fixtures/shopLinkCases.json.

## 25 Days winners and rules (2026-12-01 ~4:20 PM, owner)
- 2026-12-01 ~4:20 PM (owner): the owner chooses the 25 Days winners herself from the list of eligible entrants; there is no random draw and nothing says "random". No official rules are posted anywhere (site, Facebook, captions, sponsor email); day posts keep one line, "This giveaway isn't sponsored or run by Facebook." Guard src/test/twentyFiveDaysRulesOnFacebook.test.tsx.

## Guides audit 12-1 calls (2026-12-01 ~3:10 PM, owner pop-up)
- 2026-12-01 ~3:10 PM (owner, pop-up): the 9 gift-guide picks that only resellers sell on Walmart now (X1) are HIDDEN until Walmart sells them again, never deleted: the ORARAER gun safe (Him), the Barbie Skipper stroller set and Stroll & Play Pups (Kids), the Snoopy 1:64 truck (Monster Jam), LEGO Bluey Beach & Family Car Trip (Bluey, LEGO), the Pillow Pets Bluey and the Bluey toddler blanket set (Bluey), the Rumi 6-inch figure (KPop Demon Hunters) and the DK Festive Calendar (Pokémon). The KPop Demon Hunters and Bluey covers are redrawn without them. Hide list scripts/giftGuideSoldOut1201.mjs. Guard src/test/guidesAuditOwnerAnswers1201.test.ts.
- 2026-12-01 ~3:10 PM (owner, pop-up): For Her (H1) drops the Kitsch Cherry Blossom Dermaplaners and the Glow Recipe Fruit Babies kit; the Kitsch bonnet, the LANEIGE mask and the medicube pads stay. Guard src/test/guidesAuditOwnerAnswers1201.test.ts.
- 2026-12-01 ~3:10 PM (owner, pop-up): a product listed twice on a theme guide (T1, T2, T4, T5, T7) is one card at the cheapest store; the extra cards are held in the guide's rows file under `skipped` (Monster Jam, Cars, Bluey, Melissa & Doug). Guard src/test/guidesAuditOwnerAnswers1201.test.ts.
- 2026-12-01 ~3:10 PM (owner, pop-up): Adagio Teas (S1, Frosty's Faves Sampler, a Dec 25 sponsor) gets a card on /gift-guides/25-days-sponsors ONLY and stays on the guide blocklist for Her, Him, Kids and every other guide (spec `sponsorsPageOnly` in scripts/gift-guide-holiday-b-1120.json). Guard src/test/guidesAuditOwnerAnswers1201.test.ts.

## Walk 12-1 calls (2026-12-01 ~1:58 PM, owner pop-up)
- 2026-12-01 ~1:58 PM (owner, pop-up): the Jobs filter keeps no sign-up link (unchanged).
- 2026-12-01 ~1:58 PM (owner, pop-up): the Post a job step stays named "Budget" (unchanged).
- 2026-12-01 ~1:58 PM (owner, pop-up): the Jobs button stays "No-show" (unchanged).
- 2026-12-01 ~1:58 PM (owner, pop-up): Spanish Browse keeps "Ver todo" (unchanged; guard src/test/jobsTabsInSpanish.test.tsx).
- 2026-12-01 ~1:58 PM (owner, pop-up): the four calls above are her earlier calls kept as they were; audit round-2 findings #71, #27, #22 and #4 are closed as owner-declined (record only, no code change).
- 2026-12-01 ~1:58 PM (owner, pop-up): Q2869 YES. The signed-out Fees, Safety, SMS opt-in, Contact support and 404 pages wear the in-app look on phone web, the same as the app, as Q2836 did for Legal, Help, Support and /browse; the wide desktop browser keeps the marketing header and footer. The gift guides and Holiday Hub were not part of this call and keep their current shell. Guard src/test/oneLookPhoneAndApp1129.test.tsx.

## iOS 1.0.7 App Store submit (2026-12-10, owner pop-ups)
- 2026-12-09 (owner, pop-up): "Both" — the new 1.0.7 build goes to TestFlight and to App Review; released automatically on approval (standing rule). What's New: "Bug fixes and improvements."
- 2026-12-10 ~11:25 AM CST (owner, pop-up): "Waive for 1.0.7 (Recommended)" — journeys, a11y-prod and press-every-control are waived for version 1.0.7 only (scripts/release-gate.mjs OWNER_WAIVERS["1.0.7"]); test, write-contract and e2e-real-backend stay enforced (green on 76f1518eae); later versions are gated again.

## iOS 1.0.6 App Store submit (2026-11-30, owner pop-ups)
- 2026-11-29 ~11:45 PM (owner, pop-up): "We will need to submit a new apple build also" — 1.0.6 goes to App Review with the approved What's New text; released automatically on approval (standing rule).
- 2026-11-30 ~4:35 AM (owner, pop-up): "Waive for 1.0.6" — the four red robot checks (e2e-real-backend, journeys, press-every-control, a11y-prod) are waived for version 1.0.6 only (scripts/release-gate.mjs OWNER_WAIVERS["1.0.6"]); test and write-contract stay enforced; later versions are gated again.
- 2026-11-30 ~4:35 AM (owner, pop-up): "Drop it from the notes" — the 25 Days of Louisiana Giveaways is not mentioned in the 1.0.6 What's New text or other App Store metadata (Apple 5.3.2); last bullet is "Holiday gift guides with Cyber Monday deals and stocking stuffers."; no in-app change.

## iOS 1.0.5 App Store submit (2026-11-23, owner pop-ups)
- 2026-11-23 ~11:15 AM (owner, pop-up): "Submit today + live guide data" — submit 1.0.5 with the holiday gift guides today; the app's guides pull the latest guide data from the website (JSON only, bundled fallback).
- 2026-11-23 ~11:33 AM (owner, pop-up): "Waive for 1.0.5 (Recommended)" — the six GitHub release checks are waived for version 1.0.5 only (scripts/release-gate.mjs OWNER_WAIVERS["1.0.5"]); later versions are gated again.
- 2026-11-23 ~11:33 AM (owner, pop-up): "Leave it out of the notes (Recommended)" — 25 Days of Louisiana Giveaways is not mentioned in the 1.0.5 What's New text (Apple 5.3.2: in-app rules + "Apple is not a sponsor"); the in-app 25 Days page stays as is.

## ID check + $2 setup fee (UPDATED 2026-11-20, owner pop-up; supersedes the 10-22 / 10-30 / 11-12 Declutter rows)
- 2026-11-20 (owner, pop-up): NO ID check and NO $2 setup fee anywhere in Declutter.
  - Declutter seller: no ID before the first payout; no $2 taken from payouts; no card fee at the first listing.
  - Declutter buyer: no ID and no $2 at the first purchase (offer, counter, bundle ask, trade, checkout).
  - Free item claimer: no ID and no $2 when the giver picks them.
  - KEPT exactly as before: Helprs (ID at hire or first payout, $2 from the first payout) and delivery Helprs (ID when taking a delivery, $2 from the first delivery payout).
  - 2026-11-20: the job poster's ID check moves from posting to sending an offer (hire, direct offer, instant book, crew seat, series dates, booking a quote); anyone can post with no ID step; $2 still with the first job payment. A Helpr gets the job's street address only once the poster is ID-verified AND the Helpr has accepted the offer. PR #4823, migration 20261120205350_poster_id_at_offer_not_post.
  - 2026-11-20: no ID check for Shops, sellers or buyers (matches Declutter). Shops keeps its $2 setup fee, which is not tied to the ID step. PR #4823, migration 20261120203904_shops_no_id_check.
  - Members who already paid a Declutter $2: no automatic refund (prod 2026-11-20: 0 such members found).
  - Shipped by PR fix/declutter-no-id-1120 (migration 20261120184430_declutter_no_id_no_setup_fee; guard src/test/declutterNoIdNoSetupFee.test.ts).
