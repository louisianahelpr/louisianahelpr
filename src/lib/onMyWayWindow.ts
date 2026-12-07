/**
 * HOW LONG BEFORE THE START "I'M ON MY WAY" OPENS: ONE RULE (FTU-1729, first-time user audit 12-03).
 *
 * The server refuses the tap before 2 hours (helper_mark_on_the_way: on_the_way_too_early, "I'm On My Way turns on 2
 * hours before the job starts", owner 2026-08-24). The card face used 3 hours and the tracker 2, so from 3 to 2
 * hours out the job page's main button said "I'm on my way", and tapping it opened Working with the same button
 * greyed out. The face (helperFaceAction) and the tracker (JobTrackingView) both read this one constant now, so the
 * page, the card and the server always agree. A job with no start time keeps its own day rule (anyTimeThatDay).
 */
export const ON_MY_WAY_LEAD_MS = 2 * 60 * 60 * 1000;
