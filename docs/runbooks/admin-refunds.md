# Admin refunds (Stripe Dashboard)

## Tips are final (owner, 2026-09-27, Q781)

A tip is never refunded by the app. No edge function, cron or client path issues a
refund against a tip's PaymentIntent (guard: `src/test/tipsAreFinal.test.ts`).

If a tip must be refunded by hand in the Stripe Dashboard (a mistaken charge, a court
or card-network order), refund it with BOTH:

- `reverse_transfer=true`: pulls the tip back from the Helpr's connected account, so the
  platform does not pay the refund out of its own balance;
- `refund_application_fee=true`: returns the card-fee top-up the poster paid on top.

Then add a line to the job's admin notes naming who asked and why. Do not refund the
job's escrow PaymentIntent to "cover" a tip: tips are separate PaymentIntents
(`metadata.type = "tip"`), and the escrow refund paths do not know about them.

## A Dashboard full refund on a Declutter haul-away job whose Helpr was paid (Q1924)

A full refund made in the Stripe Dashboard on a job whose payout already went out ('released')
leaves payment_status as it is (the platform has paid twice; reconcile by hand), so the trigger
that puts a haul-away job's items back on sale never fires. The page "Full refund on a job in
'released'" names those items ("This is a Declutter haul-away job: ... (declutter item <ids>)"):
put each back on sale by hand (its declutter_haul_aways row says what it was before: live or ended).

## A full refund of a finished job from Admin > Jobs (2026-12-27)

The job stays `completed` and its payment reads `refunded`; it never becomes `cancelled` (the database refuses that move
for the server). The Helpr, or every member of a crew, is told the pay is not coming. A job whose Helpr was already paid
is refused: only a partial refund is possible there, and the platform pays for it.

If the app pages that such a job is stuck in `cancelling`, leave it there (nothing pays the Helpr while it says that) and
open its charge in Stripe FIRST:

- the refund is there: set `payment_status` to `refunded`, leave `status` as `completed`, give back any gift card
  (`restore_gift_card_for_job`), and tell both people;
- it is not there: refund the charge in the Stripe Dashboard, less the card fee, then do the step above. Never set
  `payment_status` back to `payout_pending`: the hourly payout run could pay the Helpr before the refund goes out, and a
  second refund from the app within a day reuses the first one's Stripe key.
