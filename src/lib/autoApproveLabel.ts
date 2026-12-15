/**
 * V-333 (audit 12-3): the name of the "After a job" switch that approves a finished job for the poster once the Helpr
 * marks it done with photo proof (profiles.auto_release_on_complete). It was "Instant release", which named neither what
 * is released nor that it is the approval, and read against the Helpr's 3-day payout wait. The settings switch and the
 * job card's offer toast both name it from here, so the two never drift.
 */
export const AUTO_APPROVE_LABEL = "Approve finished jobs for me";
