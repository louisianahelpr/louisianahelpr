/**
 * /jobs/settings in English (audit 12-1 High #9): the two group heads and every row's title and line, keyed by the row
 * key in jobsSettingsGroups.tsx ("jset.<key>.label" / "jset.<key>.desc"). Its own chunk (vite.config.ts
 * I18N_SCREEN_DICTS), registered on import by JobsSettings.tsx. Spanish: esJobsSettings.ts. The English matches
 * jobsSettingsGroups.tsx word for word (jobsSettingsInSpanish1201.test.tsx checks it).
 */
import { addEnglish } from "./enRegistry";

export const enJobsSettings = {
  "jset.pageTitle": "Jobs settings — Helpr",
  "jset.group.post": "When you hire help",
  "jset.group.work": "When you do jobs for others",
  "jset.saved_helpers.label": "Saved Helprs",
  "jset.saved_helpers.desc": "Helprs you saved. Offer one a job first",
  "jset.auto-tip.label": "After a job",
  "jset.auto-tip.desc": "Pick an automatic tip, and choose to approve jobs as soon as they’re marked done",
  "jset.str-settings.label": "Airbnb & VRBO cleanings",
  "jset.str-settings.desc": "Get a cleaning job ready to post after each Airbnb / VRBO checkout",
  "jset.pets.label": "My pets",
  "jset.pets.desc": "Share your pets' needs with the sitters and walkers you hire",
  "jset.home-history.label": "Home history",
  "jset.home-history.desc": "Every job done at your home, like repairs and cleanings, in one list",
  "jset.schedule.label": "Schedule",
  "jset.schedule.desc": "Jobs you posted and jobs you're helping on",
  "jset.availability.label": "Availability",
  "jset.availability.desc": "Your weekly hours and 'Available right now'",
  "jset.instant-book.label": "Instant book",
  "jset.instant-book.desc": "Let people book you now, at your lowest price (private)",
  "jset.credentials.label": "Licenses & insurance",
  "jset.credentials.desc": "Show them for jobs that need a license",
  "jset.work-record.label": "Work record",
  "jset.work-record.desc": "A record of what you've earned here, to show a landlord or lender",
  "jset.job-reminders.label": "Notifications",
  "jset.job-reminders.desc": "Choose which job reminders you get",
  // FTU-0629: the Wrapped row; its title is the screen's own, "Your 2026 Wrapped" in December and "Your 2026 so far"
  // the rest of the year (TAB_TITLES.wrapped, wrappedSeasonLabel()). Plain words with {year} (designAuditR2):
  // JobsSettings.tsx picks the season's line and fills the year.
  "jset.wrapped.label": "Your {year} year in review",
  "jset.wrapped.labelSoFar": "Your {year} so far",
  "jset.wrapped.desc": "Your year on Helpr: jobs, earnings and reviews",
  // FTU-1434: the first group, holding Schedule (it covers posted and helping jobs).
  "jset.group.both": "All your jobs",
  // FTU-0628 (fix queue 12-03 Q3-23): one line under the title says what the page is for.
  "jset.intro": "Tools for the jobs you post and the jobs you do. All optional.",
  // JOB-393 (fix queue 12-03 Q3-06): the "After a job" row states the saved settings (afterAJobRowDesc.ts).
  "jset.auto-tip.tipOff": "No automatic tip",
  "jset.auto-tip.tipPercent": "Automatic tip {n}%",
  "jset.auto-tip.tipFixed": "Automatic tip ${n}",
  "jset.auto-tip.approveOn": "We approve finished jobs for you",
  "jset.auto-tip.approveOff": "You approve each finished job",
} as const;

addEnglish(enJobsSettings);
