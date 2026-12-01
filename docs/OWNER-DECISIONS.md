
- 2026-11-18 ~8:50 AM (owner, pop-up): gift guides affiliate disclosure moves to the bottom of /gift-guides (small muted line), not the top. Owner chose this after being told FTC 16 CFR Part 255 guidance says bottom-only notices are unlikely to be seen and affiliate programs can drop non-compliant sites. Gift guides page goes public (no ?preview=1); each guide gets a #hash link for Pinterest pins.

## Walk 12-1 calls (2026-12-01 ~1:58 PM, owner pop-up)
- 2026-12-01 ~1:58 PM (owner, pop-up): the Jobs filter keeps no sign-up link (unchanged).
- 2026-12-01 ~1:58 PM (owner, pop-up): the Post a job step stays named "Budget" (unchanged).
- 2026-12-01 ~1:58 PM (owner, pop-up): the Jobs button stays "No-show" (unchanged).
- 2026-12-01 ~1:58 PM (owner, pop-up): Spanish Browse keeps "Ver todo" (unchanged; guard src/test/jobsTabsInSpanish.test.tsx).
- 2026-12-01 ~1:58 PM (owner, pop-up): Q2869 YES. The signed-out Fees, Safety, SMS opt-in, Contact support and 404 pages wear the in-app look on phone web, the same as the app, as Q2836 did for Legal, Help, Support and /browse; the wide desktop browser keeps the marketing header and footer. The gift guides and Holiday Hub were not part of this call and keep their current shell. Guard src/test/oneLookPhoneAndApp1129.test.tsx.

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
