import type { SegmentedOption } from "@/components/ui/SegmentedControl";
import { GROUP_JOBS_ENABLED } from "@/lib/groupJobs";

/**
 * Repeats is ON as of 2026-08-23 (owner approved).
 *
 * The gate this replaces was a WIRING gate, not a feature flag: the picker, the
 * schema, the standing-helper model and the per-visit charge function were all
 * finished and tested, and the only thing missing was the deployment. Until
 * `charge-recurring-visits` was deployed AND scheduled, nothing billed the saved
 * card for visit 2 onward — a poster would book twelve visits and receive one.
 *
 * Both halves are now true: the function is deployed and ACTIVE on prod, and
 * migration 20260823170000 schedules it daily at 06:00 UTC. That migration ships
 * in the SAME COMMIT as this line, which is what 20260821020000 asked for when
 * it unscheduled the withdrawn path — so the charge path and the feature cannot
 * drift apart again.
 *
 * The ordering that makes this safe lives in the function, not here: the
 * PaymentIntent succeeds FIRST and the visit's job row is inserted after, so an
 * unfunded visit cannot exist for a helpr to walk into.
 */
const RECURRING_ENABLED = true;

/** "Repeats", not "Recurring" — it names what the poster is doing rather than
 *  the billing category. */
export const JOB_TYPE_OPTIONS: SegmentedOption<"once" | "recurring" | "group">[] = [
  { value: "once", label: "One-time" },
  ...(RECURRING_ENABLED ? ([{ value: "recurring", label: "Repeats" }] as const) : []),
  ...(GROUP_JOBS_ENABLED ? ([{ value: "group", label: "Group" }] as const) : []),
];

/** Q2081 (lead 11-06): a job posted from a tenant's repair request is never a crew
 *  job, so Group is left out of the choice there. */
export const JOB_TYPE_OPTIONS_NO_CREW = JOB_TYPE_OPTIONS.filter((o) => o.value !== "group");
