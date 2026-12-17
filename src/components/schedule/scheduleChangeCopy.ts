/**
 * The words around a date-change request, by who reads them (JOB-618, JOB-625; audit 12-03). Pure, so the dialog,
 * the pending line and the clash warning are tested without a screen.
 *
 * `viewer` is the person reading: "helper" (the hired Helpr) or "poster". `otherFirst` is the other person's first
 * name, or null when it is not loaded (the line then says "the other person").
 * `currentWhen` is the job's current slot as the card prints it ("Thu, Dec 4 at 9:00 AM").
 */
export type ScheduleViewer = "helper" | "poster";

const other = (otherFirst: string | null | undefined) => otherFirst?.trim().split(/\s+/)[0] || null;

/** The ask dialog's description: nothing moves until the other person says yes, and the job keeps its time until then. */
export function askChangeDescription(viewer: ScheduleViewer | undefined, otherFirst: string | null | undefined, currentWhen: string): string {
  const who = other(otherFirst) ?? "The other person";
  // A Helpr who asked to move a job still owes the day-before confirm of the CURRENT slot: the sweep reposts on a
  // missed confirm whatever is pending (sweep_confirm_reminders_and_repost).
  if (viewer === "helper") {
    return `${who} has to say yes before anything changes. Until then, the job is still ${currentWhen}: confirm that time as usual, or the job can be reposted. Pay stays the same.`;
  }
  return `${who} has to say yes before anything changes. Until then, the job is still ${currentWhen}. Pay stays the same.`;
}

/** The asker's own pending line. */
export function askedByMeLine(newWhen: string, otherFirst: string | null | undefined, currentWhen: string): string {
  return `You asked to move this to ${newWhen}. Until ${other(otherFirst) ?? "the other person"} says yes, the job is still ${currentWhen}.`;
}

/** The warning when an accept finds the Helpr already booked at the new time. */
export function clashWarning(viewer: ScheduleViewer | undefined, otherFirst: string | null | undefined): string {
  if (viewer === "helper") return "You're already booked for another job at that time, so this change couldn't go through. The original date and time stay.";
  const who = other(otherFirst) ?? "Your Helpr";
  return `${who} is already booked at that time, so this change couldn't go through. The original date and time stay.`;
}
