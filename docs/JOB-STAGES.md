# A job's stages, once hired

Rule as of 2026-12-28 (jobs-work audit, JWO-01 to JWO-34). [JOB-LIFECYCLE.md](JOB-LIFECYCLE.md) is the contract the owner
approved for the ordinary job. This table says how each stage works for every KIND of job. The job page, the cards, the
reminders, the emails and the preview (`/admin/preview/job`) follow it. A new notice or button is added here first.

## The kinds of job

| Kind | How the row says it | What is different |
|---|---|---|
| One Helpr | `helper_id` set, no `parent_job_id`, not `is_group_job` | The ordinary job. |
| Crew | `is_group_job`, `helper_id` NULL | Each Helpr has their own steps on `group_job_helpers`. No day-of confirm, never reposted. |
| Visit | `parent_job_id` set | One date of a repeating job. Asked to confirm, never reposted, has no other date to move to. |
| Same-day hire | hired, or time moved, inside the last 2.5 hours (2026-12-28) | Asked to confirm, never reposted. |
| Any time that day | no `start_time` | Reposted at 10 PM the night before (as of 2026-12-28). On its own day the confirm is still asked, nothing is reposted, and nobody is "late". |
| Agreed extra day | `job_continue_days` status `set` | The job stays under way. That day's check-ins run again; day 1's stamps are history. |
| Agreed come-back | a refund request answered with a new date | The job stays under way and its date moves. No confirm. |

## Shared rules, and where each one lives

All values as of 2026-12-28.

| Rule | One owner | The rule |
|---|---|---|
| Confirm deadline | `job_confirm_rule_at` (SQL; everyone asks it through `job_confirm_rule`) | 2 hours before the start, or 1 hour after the last of the offer, the yes and an accepted move, never past the start. None when that was in the last 2.5 hours. One that ended while the app was down is 1 hour after it came back. |
| The same in the app | `_shared/confirmDeadline.ts`, given the job | Works out the ordinary one, and takes the server's answer (`my_confirm_deadlines`) for a moved time or an outage. |
| Is it reposted? | the same rule; `sweep_confirm_reminders_and_repost` acts on it | Only a deadline before the start, never a crew, never a visit. No notice names a time or a repost that won't come. |
| Who gets a start reminder | `sweep_helpr_start_reminders`, `sweep_job_start_reminders` | Someone who said yes and has not left. A crew's go on after its first member sets out. |
| Proof of arrival | `mark_helper_arrival`, `rpc_group_member_mark_arrival` | The phone's location or the poster's confirm. A tap alone is a claim, so the poster is asked. |
| Which arrival stops a no-show report | `report_helper_no_show`, `rpc_poster_report_member_no_show` | One Helpr: a proved or confirmed one. A crew member: any check-in at all (why, and what comes next, is under "Open: a crew member who only says they came"). |
| No-show report opens | `noShowOpens.ts` and the same two functions | 30 minutes after the start; with no start time, once the day is over. |
| An extra day's step | `jobOnContinueDay` | Until its check-in opens (2 hours before) the plan. That day, the tracker. After that day, finishing it. |
| Early approval and early pay on a crew | `approve_early_crew_members`, `crew_members_due_early_payout`, `process-scheduled-payouts` | An open report stops them. One taken back or settled does not. |
| Which notices are emailed | `jobs_notice_email_type` | Listed there by title, under the member's own switches. |

## The stages

"Emailed" means `jobs_notice_email_type` names the notice. Every notice is also in the app and a push.

| Stage | Clock (as of 2026-12-28) | Poster sees, can tap | Helpr sees, can tap | Notices |
|---|---|---|---|---|
| Booked | until midnight the day before | The date. Message; in the menu: change the date, cancel | Greyed Confirm with when it opens. Message; ask for a new time, cancel | "You're booked" (emailed) |
| Confirm asked | from midnight the day before | Confirm it's still on; who has not confirmed | **Confirm**, with the deadline, and the repost only if there is one | "Still on for tomorrow?" / "today?"; "Confirm you'll be there"; to the poster in the last 12 hours, "Your Helpr hasn't confirmed yet" |
| Confirm missed | at the deadline | The job is listed again | "Job reposted. Don't go." | "Job reposted" (emailed). Visit, crew or same-day hire: still booked, asked again |
| Time to go | 2 hours before, to the start | Waiting on the Helpr | **I'm on my way** | "Your job starts in 2 hours", "Time to head out", "Starting soon" (emailed) |
| Start passed, not on the way | from the start | Not on the way yet. Report no-show from 30 minutes; the release is in the menu | **I'm on my way**; Running late (10 minutes to 3 hours); Cancel job, with a reason | "Start time passed" (emailed) |
| On the way | until they arrive | Where they are. Message; "Need to call it off?" in the menu | **I've arrived** | "... is on the way" |
| Arrived, not proved | first ask after 30 minutes | "Is ... at the door?" with the distance. **Confirm they've arrived** | Waiting on the poster | the question once, then `arrival-confirm-reminder` (each crew member on their own) |
| Working | until marked done | Working | Photos if asked for, **Mark it done** | "... started work" (emailed) |
| Marked done | review window | **Approve**; Something's not right in the menu | Waiting on the poster | "Please review the work" (emailed) |
| Fix asked | the fix deadline | What was asked and by when | **Mark fix done** | "... asked for a fix" (emailed) |
| Refund asked | the answer deadline | The request. No new day is offered beside it | **Answer** | "Refund request" (emailed) |

## Where a kind of job differs

| Stage | Crew | Visit | Extra day or come-back |
|---|---|---|---|
| Day before | "Your crew job is tomorrow. Nothing to confirm." | Confirm asked, and followed up, with no repost in the words | Extra day: "Confirm I'll be there" until check-in opens. Come-back: nothing to confirm |
| That day | The poster sees how many are on the way, there and done | As one Helpr | Both told 2 hours before |
| Nobody came | Reported one by one; the others carry on | Closes when its day is over, full refund for that visit, the others stay | "Didn't come back" / "Can't come back" |
| One part went wrong | **Something's not right** under that Helpr. The whole crew's pay is held; the others still set out, check in and finish. The crew reads that one person's part has a problem; the name and the words go to that Helpr, the poster and an admin, and that Helpr can answer. An admin decides Pay or Refund for every member. **Take it back** leaves the crew as if it was never reported | As one Helpr | As one Helpr |
| Never marked done | `stalled-completion-reminder` follows the crew up | As one Helpr | That evening, both asked. Once the day has gone the Helpr's button is **Mark it done**, its photo first when one is owed |

## Open: a crew member who only says they came (JWO-05)

Today a crew member who taps "I've arrived" from anywhere can't be reported as a no-show, so the poster can only
message them, or report the job. Letting the report through as it is would be worse: it adds a strike, deletes the member's row
with their photos, and gives them no way to answer. That was built on 2026-12-28 and taken back the same day. The fair
version, in this order, all of it or none:

1. The poster is reminded about an arrival nobody proved, 30 minutes and 2.5 hours after the check-in, and an admin is told
   at 24 hours (built: `arrival-confirm-reminder`).
2. The report becomes "Eli isn't here". It holds that member's share only; the rest of the crew carries on.
3. Nothing is deleted. The row keeps its check-in, distance and photos, with a "reported" stamp beside them.
4. The member is asked at once ("Pat says you didn't come. Are you there?"), and has 24 hours to answer, with photos.
5. No answer in 24 hours: it becomes a no-show, with the strike that has today. An answer: an admin decides that share on
   the same card as any crew report. No strike until then.
6. The button shows beside a member whose arrival nobody proved, from 30 minutes after the start, under "Confirm they've
   arrived", never in its place.

## Money and strikes

This table changes no fee, strike or payment time. An amount on a job is shown to the cent and is the same on the page,
the card and the dialog (`formatPriceExact`).

Guards: `src/test/jobDayNoticesOneRule.test.ts`, `src/test/pglite/jobDayNoticesOneRule.pglite.mjs`,
`src/test/pglite/reportOneCrewMember.pglite.mjs`, `src/test/confirmDeadlineOneRule.test.ts`,
`src/test/pglite/oneConfirmDeadline.pglite.mjs`, `src/test/crewReportsAreFair.test.tsx`,
`src/test/crewReportsAreFair.edge.test.ts`, `src/test/pglite/crewReportsAreFair.pglite.mjs`.
