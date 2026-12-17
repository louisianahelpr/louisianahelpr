import { BadgeCheck, Bell, CalendarDays, ClipboardList, Clock, Coins, FileText, Gift, Heart, Home, PawPrint, Zap } from "lucide-react";
import type { MenuItem } from "./types";
import { SECTION_TINT } from "./workMenuGroup";
import { TAB_TITLES } from "@/pages/profile/types";

/**
 * JOBS SETTINGS (owner standing rule, 2026-10-19: "anything belonging to a
 * section lives in that section, not in Profile"; lead decision option A).
 * These rows used to be Profile's "Work" group and a few of its Money and
 * Account rows; they are Jobs things, so they live at /jobs/settings, reached
 * from the gear at the end of the Jobs tabs row (desktop: the gear plus the word
 * "Jobs settings") and from My Jobs under your photo (phone); FTU-0627. Each row still opens its
 * existing /profile?tab= page, so every old link keeps working.
 *
 * Static on purpose: no profile field changes a row, so the page paints whole. (JOB-393: JobsSettings swaps the
 * "After a job" line for what is set, read from the own profile already cached; no new read.)
 */
export const JOBS_SETTINGS_GROUPS: { title: string; items: MenuItem[] }[] = [
  // FTU-1434: Schedule lists jobs you posted and jobs you help on, so it sits in its own first group, not under
  // "When you work" where a poster would never look for their calendar.
  {
    title: "All your jobs",
    items: [
      { key: "schedule", label: "Schedule", icon: <CalendarDays className="w-5 h-5" />, desc: "Jobs you posted and jobs you're helping on", tint: SECTION_TINT.work, href: "/profile?tab=schedule" },
    ],
  },
  {
    // V-145 (Q3-39): "post" and "work" read as social posts or a day job; the heads say what they mean.
    title: "When you hire help",
    items: [
      { key: "saved_helpers", label: "Saved Helprs", icon: <Heart className="w-5 h-5" />, desc: "Helprs you saved. Offer one a job first", tint: SECTION_TINT.work, href: "/profile?tab=saved_helpers" },
      { key: "auto-tip", label: "Tips and approvals", icon: <Coins className="w-5 h-5" />, desc: "Pick an automatic tip, and choose to approve jobs as soon as they’re marked done", tint: SECTION_TINT.work, href: "/profile?tab=auto_tip" },
      { key: "str-settings", label: TAB_TITLES.str_settings, icon: <Home className="w-5 h-5" />, desc: "Get a cleaning job ready to post after each Airbnb / VRBO checkout", tint: SECTION_TINT.work, href: "/profile?tab=str_settings" },
      { key: "pets", label: "My pets", icon: <PawPrint className="w-5 h-5" />, desc: "Share your pets' needs with the sitters and walkers you hire", tint: SECTION_TINT.work, href: "/profile?tab=pets" },
      { key: "home-history", label: "My home's job history", icon: <ClipboardList className="w-5 h-5" />, desc: "Every job done at your home, like repairs and cleanings, in one list", tint: SECTION_TINT.work, href: "/profile?tab=home_history" },
    ],
  },
  {
    title: "When you do jobs for others",
    items: [
      { key: "availability", label: "Availability", icon: <Clock className="w-5 h-5" />, desc: "Your weekly hours and 'Available right now'", tint: SECTION_TINT.work, href: "/profile?tab=availability" },
      // CMP-4: the private least-you'd-take per kind of work, so posters can book you now.
      { key: "instant-book", label: TAB_TITLES.instant_book, icon: <Zap className="w-5 h-5" />, desc: "Let people book you now, at your lowest price (private)", tint: SECTION_TINT.work, href: "/profile?tab=instant_book" },
      // Q2200: the owner asked for Licensed & Insured in the Helpr's Jobs settings (it also stays in Shops > Shop settings).
      { key: "credentials", label: TAB_TITLES.credentials, icon: <BadgeCheck className="w-5 h-5" />, desc: "Show them for jobs that need a license", tint: SECTION_TINT.work, href: "/profile?tab=credentials" },
      { key: "work-record", label: "Work record", icon: <FileText className="w-5 h-5" />, desc: "A record of what you've earned here, to show a landlord or lender", tint: SECTION_TINT.work, href: "/profile?tab=work_record" },
      // Jobs polish #124 (12-02): Job reminders were only reachable from Profile > Notifications. A link only:
      // every reminder stays on by default there. The row carries the screen's own title (owner 10-08,
      // profileRowsMatchTheirPages); its line says what is there. Guard: src/test/jobsSettingsInSpanish1201.test.tsx.
      { key: "job-reminders", label: TAB_TITLES.notifications, icon: <Bell className="w-5 h-5" />, desc: "Choose which job reminders you get", tint: SECTION_TINT.work, href: "/profile?tab=notifications&show=job-reminders" },
      // FTU-0629: Wrapped had no way in (nothing linked to ?tab=wrapped). The row carries the screen's own title.
      { key: "wrapped", label: TAB_TITLES.wrapped, icon: <Gift className="w-5 h-5" />, desc: "Your year on Helpr: jobs, earnings and reviews", tint: SECTION_TINT.work, href: "/profile?tab=wrapped" },
    ],
  },
];
