/**
 * The job tracker's step button in English (F260q, owner 11-11 "Spanish everything"): the ACTION each next step is
 * named by (STATUSES' action in trackerSteps.ts: "I'm on my way", "I've arrived", ...) and the retry after a refused
 * arrival. Its own small chunk (vite.config.ts I18N_SCREEN_DICTS), loaded with the tracker (JobTrackingView), never on
 * boot. trackerSteps.ts keeps the English (other screens and tests read it). Spanish: esTracker.ts.
 */
import { addEnglish } from "./enRegistry";

export const enTracker = {
  "trk.act.confirmed": "I've accepted",
  "trk.act.job_confirmed": "Confirm this job",
  "trk.act.on_the_way": "I'm on my way",
  "trk.act.arrived": "I've arrived",
  "trk.act.working": "Start working",
  "trk.act.done": "Mark it done",
  "trk.retryLocation": "Try my location again",
  // JOB-256 (12-03): what the en-route location watch actually got, told to the Helpr while on the way.
  "trk.share.background": "Sharing your location with {name} until you tap I've arrived.",
  "trk.share.foreground": "Sharing your location with {name} while this screen is open. Keep it open until you tap I've arrived.",
  "trk.share.denied": "Location is off, so {name} can't see you on the map. Turn on Location for Helpr in your phone's Settings, then tap Try again.",
  "trk.share.unavailable": "We can't get your location, so {name} can't see you on the map.",
  "trk.share.retry": "Try again",
  "trk.share.posterFallback": "the person who posted it",
  // JOB-253 (12-03): the Helpr's toast when they tap Arrived on a job with no map pin (arrivalVerdictMessage).
  "trk.verdict.noPin": "You're checked in. This job's address has no map pin, so your location can't be matched to it.",
  "trk.verdict.thenPoster": "The person who posted this job now taps \"Confirm they've arrived\" so you can start working.",
  // FTU-0513: under the amber "has to tap Confirm they've arrived" line, the way out when nobody is there.
  "trk.arrivalWayOut": "We've told {name}. Not there? Message them, or tap More, then Report a problem, and pick \"wasn't there or wouldn't respond\".",
  // FTU-0519: the quiet Location line names the one way to retry (pull down to refresh; the retry chip is gone).
  "trk.gpsBenefit": "Turn Location on, then pull down to refresh. GPS proof you were here lets you start now and helps if the job is disputed.",
} as const;

addEnglish(enTracker);
