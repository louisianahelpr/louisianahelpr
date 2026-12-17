/**
 * THE ONE SENTENCE FOR THE BEFORE-PHOTO GATE ON "START WORKING".
 *
 * Exported because two surfaces say it and they must not drift: the client's
 * disabled "Start working" reason (JobTracking), and the copy for
 * `tracker_requires_before_photo`, which is what
 * `enforce_job_tracking_arrival_gate()` raises when a write reaches the server
 * anyway (20260919195158). It NAMES THE CONTROL that clears it, by the words on
 * it: the row's primary "Take before photo" (JOB-281; photoPrimaryLabel), because a disabled button whose
 * reason does not say what to press is the defect, not the gate.
 */
export const BEFORE_PHOTO_GATE_REASON =
  'Tap "Take before photo" and add one before you start working. It\'s the record of how the job looked when you got there.';
