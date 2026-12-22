/** The poster waits on a Helpr who never checked in (posterStatusLine): no-show leads, release only warns (G15). */
export const NO_ARRIVAL_WAITS: ReadonlySet<string> = new Set(["overdue_no_show", "started_no_checkin"]);
/** The hired Helpr's done step (helperFaceAction.ts, key "done"). */
export const DONE_FACE_LABEL = "Mark it done"; // helperFaceAction's done label (JA-56)
/** A crew job whose roster the poster follows on the page (JA-32): filling, booked, under way, being fixed, done. */
export const CREW_ROSTER_STATUSES: ReadonlySet<string> = new Set(["open", "accepted", "in_progress", "revision_requested", "completed", "disputed"]);
