# Porch pickup: one table of states

Written 2026-12-28 (audit findings DBU-02 to DBU-05, DBU-09, DBU-12). The cards, the reminders and the deadlines follow
this table. Guard: `src/test/porchPickupStates.test.ts` (cards) and `src/test/pglite/dbuPorchPickupStates.pglite.mjs`
(server).

**The clock is the window the buyer picked** (`declutter_orders.pickup_slot_start` to `pickup_slot_end`), or the seller's
"out until" when that is later. `declutter_bookings.slot_end` is always 30 minutes after the start and is never the end
of a porch window. An older booking for a whole day ends when that Louisiana day ends.

| # | What happened | Buyer sees, and can tap | Seller sees, and can tap | What the clock does |
|---|---|---|---|---|
| 1 | Paid, no time picked | Needs you. Pick a pickup time | Waiting on the buyer | At paid + 7 days with nothing booked the order closes (existing rule) |
| 2 | Time booked, not here yet | Upcoming. Wait for the porch photo. Move once | Put it out that day and post the photo. Move once | One hour before: the buyer is told the window and not to go before it is out; the seller is told by when |
| 3 | In the window, no photo | Upcoming. "The seller has until <end>". **I have it**, under Details, once the booked time starts | Take the porch photo | Nothing yet |
| 4 | Window over, no photo | Needs you. "The seller didn't put it out by <end>": **It wasn't put out**, or **I have it** | Photo until the day ends, or **The buyer has it** | A day after the time, then weekly: both are reminded of those steps. 72 hours: our team is told |
| 5 | Photo in | Needs you. I got it. Report a problem, "It isn't there" included. **Can't pick another day**: the card says to message the seller | It's out. Waiting on the buyer. The seller can still move it, once | Finishes by itself 24 hours after the later of the start and the photo (existing rule) |
| 6a | Moved to another day before it was out | Back to 2 | Back to 2 | From the new window |
| 6b | Moved to another day by the seller after it was out | Back to 2 | Back to 2. The old photo is kept and no longer counts | From the new window. Another time the same day keeps the photo |
| 7 | "It wasn't put out" sent | Waiting. The seller has 24 hours | Answer, or say they missed it | No answer in 24 hours: refund and a strike (existing rule) |
| 7b | The same, after 6b | On hold. Our team decides | On hold. Add your side | No refund by itself: it was out once, so the buyer may have it |
| 8a | "I have it", no photo (owner 2026-12-29) | Time to check it, as after "I got it" | Paid after it | The buyer's word finishes the sale. No undo |
| 8b | "The buyer has it" sent | On hold. Add your side | On hold. Our team decides | No photo, no automatic payment (owner 10-18). Our team finishes the sale |
| 9 | "I got it" | Time to check it, a day (rule as of 2026-12-28) | Paid after it | Existing rule |

**Taken back.** A member who took back their own report on the order can't send another (existing rule), so where the
table offers "It wasn't put out" or "The buyer has it", their card points to Support. "I have it" is not a report, so it stays.

## Who gets the money

Proof, every line: `src/test/pglite/porchWhoGetsTheMoney.pglite.mjs`.

| The taps | How it ends |
|---|---|
| **The buyer has the item** | |
| Out, the buyer asks for another day | Refused. Finishes and pays the seller |
| Out, the buyer picks another time the same day | The photo stays, "It wasn't put out" is refused. Pays the seller |
| Out, the seller moves the day, the buyer says it wasn't put out | Our team decides |
| Out, the buyer says it isn't there | Our team decides |
| No photo, the buyer says "I have it" | Pays the seller |
| A report taken back, then "It wasn't put out" | Refused. Held, and "I have it" still finishes it |
| Never a photo, "It wasn't put out", the seller answers | Our team decides |
| Never a photo, "It wasn't put out", the seller says nothing for 24 hours | Refunded, and a strike for the seller (existing rule) |
| Out, the seller says the buyer never came, and the buyer books nothing | The item price goes back on day 7, and the buyer gets a strike (existing rule) |
| The same, the seller never moved the day, the buyer books again, says it wasn't put out, and the seller says nothing for 24 hours | Refunded, and a strike for the seller (existing rule) |
| The same, but the seller had moved the day | Our team decides |
| The photo was not posted, the buyer takes it and moves the day, then says it wasn't put out, and the seller says nothing for 24 hours | Refunded, and a strike for the seller (existing rule): nothing shows it was out. Held while nobody says anything |
| Out, the seller says the buyer never came, the buyer books again, it is put out again, the seller says "didn't come" a second time, and the buyer says nothing for 24 hours | The item price goes back, and the buyer gets a strike (existing rule) |
| Out, the buyer can't come, the seller won't move it, and nobody says anything | Pays the seller. The buyer can report a problem first, which stops it |
| **It was never put out** | |
| No photo, nobody says anything | Held. Our team looks at day 60 |
| Out once, the seller moves the day, not put out again | Held |
| "The buyer has it" with no photo | Our team decides |
| "I have it" before the booked time starts, or while "It wasn't put out" runs, or a photo after the day | Refused |
| A photo, then the item taken back in, and the buyer says nothing for 24 hours | Pays the seller (existing rule, owner 10-18). "It isn't there" stops it |

Before the booked time starts, "I got it" stays off until the photo is in (owner 2026-11-03). From then on the buyer may
finish the sale without it (owner 2026-12-29; `20261230002531`). The seller never can, and time alone never pays a porch
sale with no photo.
