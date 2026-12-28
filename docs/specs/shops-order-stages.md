# A Shops order: one table of states

Written 2026-12-28 (audit findings SSH-01, SSH-02, SSH-13, SSH-14, SSH-19, SMA-01, SMA-02, SMA-17, SMA-19, SMA-22). Both
cards, the notices, the emails and the sweeps follow this table. Guard: `src/test/shopsOrderStages.test.ts` (words and
channels) and `src/test/pglite/shopsAudit1227.pglite.mjs` (server, every migration applied).

**Whose turn** is who has to do something. **The ready day** is `shop_orders.ready_date`, a Louisiana day. All times are
rules as of 2026-12-28; none of them changed with this table except where a finding is named.

## Every order with a day (pickup, left out, shop delivers, Helpr delivers, work done)

| # | What happened | Whose turn | Buyer sees, and can tap | Shop sees, and can tap | What the clock does |
|---|---|---|---|---|---|
| 1 | Sent, card held | Shop | Waiting for the shop. **Withdraw order**, free | Waiting for your answer, with the time left. **Accept**, **Decline** | 24 hours, or when the shop closes on the ready day if that is first (SSH-19): the hold comes off |
| 2 | Declined, dropped or withdrawn | Buyer | Nothing charged. **Pick another day** (SSH-22) | Under Done | Nothing |
| 3 | Accepted, before the ready day | Shop | The day, where to go, and until when it can be cancelled for a refund. **Cancel order** | To make. **Mark ready**, **Cancel order** | The evening before and that morning both sides are told (SMA-19) |
| 4 | Marked ready | Buyer | "The shop marked it ready", where to go. **I got it**, **I didn't get it**; left out, **Something's wrong** too (SSH-02) | **Handed over** on the ready day | The refund time may end at the tap, by the order's own cancel rule |
| 5 | The ready day passed, not marked ready | Shop | "{day} has passed and the shop hasn't marked this ready." **I didn't get it** first, **I got it** after it. No cancel that keeps the money (SSH-01) | **Mark ready** or **Handed over** | The next day both sides are asked. Nothing refunds by itself; on day 60 our team is told |
| 6 | The shop says it was handed over | Buyer | "The shop says you have it", with the time. **I got it**, **I didn't get it**, **Something's wrong** | When it is paid, and why | 48 hours, then it finishes and the shop is paid |
| 7 | "I got it" | Nobody | Done. **Something's wrong** for 24 hours. Leave a review | When the money goes out | 24 hours, then the shop is paid |
| 8 | A problem was reported | Our team | Nobody is paid until our team looks. **Take back my report** | What the buyer said. Add your side | Held until our team decides |
| 9 | The shop says the buyer missed it | Buyer | **I was there**, with the time | It waits on the buyer | Can be sent only after a full open day the buyer knew about; marked ready after closing time counts as late (SMA-01, SMA-22). 48 hours with no answer: the shop is paid, a strike for the buyer |
| 10 | Finished by itself | Nobody | Done, with a way to Support (SMA-18) | When the money goes out | The shop is paid |
| 11 | Refunded or cancelled | Nobody | What came back and when | What it means for its pay | Nothing |

What each kind changes:

| Kind | What is different |
|---|---|
| Pickup, in person | The address shows from the accept until the shop marks it handed over, the order is finished, or it goes to our team (state 8, or day 60) (SSH-14) |
| Left out | The shop takes a ready photo: **Take photo and mark ready**. No photo within 3 days after the ready day: refunded in full, a strike for the shop. The shop is told the last day, and again on it (SMA-17) |
| Shop delivers | **Delivered** instead of Handed over. The shop sees the buyer's address after it accepts |
| Helpr delivers | The Helpr's drop-off starts the clock, 24 hours, and the shop has no handed-over tap. **The Helpr didn't come** 15 minutes after the booked pickup. No Helpr: it becomes a pickup and the delivery price goes back |
| Work done (a service) | **Mark complete** and **It's done**. At the buyer's place the shop goes there and sees the address after it accepts |
| Custom | Starts from a request (7 days to answer) and a price (7 days to order it). With half paid now, the rest is taken from the ready day and "I got it" waits for it |

## A preorder

Paid in full when it is sent, so there is no accept (state 1) and no day to choose. It is ready from 14 days before the
ready-by date. A buyer can cancel for everything back until it is marked ready or handed over (SMA-02).

| What happened | Whose turn | Buyer | Shop | Clock |
|---|---|---|---|---|
| Paid, not ready | Shop | Ready by {date}. **Cancel preorder** | **Mark ready**, move the date once, **Cancel order** | The goal date, when it has one: not reached, refunded in full |
| Ready-by date passed | Shop | The same, and by when it is refunded | "This preorder was due {day}", with the last day | 7 days after ready-by: refunded in full, unless the shop marked it ready or handed over (SMA-02) |
| Ready or handed over | Buyer | States 4 to 10 | States 4 to 10 | Never refunded as late |

## A download

Charged when it is bought, and it can't be cancelled; both are said before paying (SSH-21). The buyer has 72 hours to report a file that is broken or not as
described; then the shop is paid. A report holds the money until our team decides.

## Shipping

Not offered. The shop, a Helpr or the buyer carries every order.

## The notices

Every one is in the app and on the phone (type `shops_orders`, unless the member turned the topic off). **Email** says
which also go by email (`trg_email_shop_order_notice`); a buyer notice that names a refund is emailed too, whatever its
title.

| Notice | To | State | Email |
|---|---|---|---|
| New order | Shop | 1 | yes |
| New preorder | Shop | Preorder paid | yes |
| Order sent | Buyer | 1 | no |
| Order accepted | Buyer | 3 | yes |
| Order declined | Buyer | 2 | yes |
| Order not answered | Buyer | 2 | yes |
| Order could not go through | Buyer | 2 | yes |
| Order dropped | Shop | 2 | yes |
| Order withdrawn | Shop | 2 | yes |
| Your order is for tomorrow | Buyer | 3 | yes |
| Your order is for today | Buyer | 3 | no |
| Order due tomorrow | Shop | 3 | yes |
| Orders due tomorrow | Shop | 3 | yes |
| Order due today | Shop | 3 | no |
| Orders due today | Shop | 3 | no |
| Your order is ready | Buyer | 4 | yes |
| This order isn't marked ready | Shop | 5, left out or a preorder | yes |
| Your order isn't ready yet | Buyer | 5, left out or a preorder | yes |
| Last day for the ready photo | Shop | 5, left out | yes |
| Did you get your order? | Buyer | 5 | yes |
| Did the buyer get this order? | Shop | 5 | yes |
| The shop says you have your order | Buyer | 6 | yes |
| The shop says the work is done | Buyer | 6 | yes |
| Pickup problem reported | Shop | 8 | yes |
| Delivery problem reported | Shop | 8 | yes |
| Problem reported | Shop | 8 | yes |
| The shop says you missed your pickup | Buyer | 9 | yes |
| The shop says you missed your delivery | Buyer | 9 | yes |
| The shop says you missed your appointment | Buyer | 9 | yes |
| No-show reported | Shop | 9 | yes |
| No-show recorded | Shop | 9 | yes |
| Payment sent | Shop | 7, 10 | yes |
| Order refunded | Both | 11 | yes |
| An order was refunded | Shop | 11 | yes |
| Part of your order refunded | Buyer | 11 | yes |
| Part of an order refunded | Shop | 11 | yes |
| Order cancelled | Shop | 11 | yes |
| Order cancelled late | Shop | 11 | yes |
| Order cancelled by the shop | Buyer | 11 | yes |
| Preorder cancelled | Shop | 11 | yes |
| Your download is ready | Buyer | Download | yes |
| Order paid in full | Buyer | Custom, the rest paid | yes |
| Confirm your home-kitchen sales | Shop | Each January | yes |

## Still the owner's to decide

- State 5: whether cancelling after a missed ready day gives the money back by itself (today our team decides).