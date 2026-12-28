/**
 * CLASS GUARD (Q1313): every "Notify me when work lands" button is PUSH ONLY and
 * every one goes the same place.
 *
 * Owner, 2026-10-05: the button is push only, no email list. Signed in it saves
 * the job-match push preference and asks the device for permission; signed out
 * it goes to quick sign-up with a reason the page words. Before this, the
 * signed-in button on the feed just opened the Notifications settings tab (it
 * did not turn anything on) and both guest buttons went to a bare /signup that
 * never said why the visitor was there.
 *
 * THE CLASS, from the source tree: every non-test src file whose CODE (comments
 * blanked) carries one of the Notify button labels. Each label's handler must
 * be the shared one (useNotifyWhenWorkLands, or NOTIFY_SIGNUP_URL for the
 * guest-only surfaces), never an inline navigate to a bare /signup or to the
 * settings tab.
 *
 * @mutate src/components/dashboard/EmptyFeedActions.tsx | label: wordInLang("jh.empty.notifyWhenLands", "Get job alerts"), onClick: onNotify | label: wordInLang("jh.empty.notifyWhenLands", "Notify me when one lands"), onClick: () => navigate("/signup")
 * @mutate src/pages/home/DashboardGuest.tsx | <GuestListEnd filters={filters} onNotify={() => navigate(NOTIFY_SIGNUP_URL)} /> | <GuestListEnd filters={filters} onNotify={() => navigate("/notify-me")} />
 * @mutate src/pages/home/DashboardGuest.tsx | onClick: () => navigate(NOTIFY_SIGNUP_URL), | onClick: () => navigate("/signup"),
 * @mutate src/lib/notifyWhenWorkLands.ts | export const NOTIFY_PREF_PATCH = { push_enabled: true, job_matches: true } as const; | export const NOTIFY_PREF_PATCH = { push_enabled: false, job_matches: true } as const;
 * @mutate src/lib/notifyWhenWorkLands.ts | .select("user_id"); | ;
 * @mutate src/pages/auth/Signup.tsx | const subtitle = signupSubtitle(searchParams.get("reason"), searchParams.get("redirect")) | const subtitle = undefined
 * @mutate src/hooks/useNotifyWhenWorkLands.ts | toast(wordInLang("jh.nt.on", "Job alerts are on. We'll tell you when new jobs are posted.")); | toast.success("You're set. We'll ping you when paid work lands.");
 * @mutate src/hooks/useNotifyWhenWorkLands.ts | toast.warning(wordInLang("jh.nt.blocked" | toast.message(wordInLang("jh.nt.blocked"
 * @mutate src/hooks/useNotifyWhenWorkLands.ts | } else if (outcome === "dismissed") { | } else if (outcome === "never") {
 * @mutate src/lib/jobIntent.ts | return reason === "notify" ? t("signup.notifySubtitle") : undefined; | return undefined;
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { blankComments } from "./helpers/blankNonCode";
import { trackedFiles } from "./helpers/trackedFiles";
import { NOTIFY_PREF_PATCH } from "@/lib/notifyWhenWorkLands";
import { NOTIFY_SIGNUP_URL, notifySignupSubtitle } from "@/lib/jobIntent";
import { enSignupWhy } from "@/lib/i18n/enSignupWhy";

const NOTIFY_SIGNUP_SUBTITLE = enSignupWhy["signup.notifySubtitle"];

const ROOT = process.cwd();
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

// Case-insensitive: J8 (2026-10-20) put the labels in sentence case ("Notify me when one lands").
const LABEL = /Notify me when (?:work|one) lands|Get pinged when a job lands|Get job alerts/i;
const SHARED_HANDLER = /NOTIFY_SIGNUP_URL|notifyWhenWorkLands/;

function sourceFiles(): string[] {
  return trackedFiles("src").filter((f) => /\.(ts|tsx)$/.test(f) && !/\.test\.tsx?$/.test(f) && !f.includes("/test/"));
}

/** Files whose code (comments blanked) carries a Notify button label. A dictionary (src/lib/i18n/, polish 12-2: the
 *  guest map's "Get pinged when a job lands" in enPublic.ts) holds the words, not a button: the button is where it is drawn. */
function labelFiles(): string[] {
  return sourceFiles().filter((f) => !f.includes("/lib/i18n/") && LABEL.test(blankComments(read(f))));
}

describe("Notify me when work lands is push only (Q1313)", () => {
  it("inventory: the four button surfaces are found (floor, so the scan cannot go empty)", () => {
    const found = labelFiles();
    expect(found.length).toBeGreaterThan(2);
    const files = found.map((f) => f.replace(/^.*src\//, "src/")).sort();
    expect(files).toEqual([
      "src/components/dashboard/EmptyFeedActions.tsx",
      "src/components/dashboard/GuestEmptyStateActions.tsx",
      "src/pages/home/DashboardGuest.tsx",
      "src/pages/jobs/EmptyJobsWaysOut.tsx",
    ]);
  });

  it("every Button carrying a Notify label uses the shared handler or the passed-in onNotify", () => {
    let checked = 0;
    for (const f of labelFiles()) {
      const code = blankComments(read(f));
      const m = LABEL.exec(code);
      if (!m) continue;
      const before = code.slice(0, m.index);
      // An EmptyStateActions action (owner 11-02, one empty-Browse layout): { label: "<Notify label>", onClick: <handler> }.
      // Q3-23 review: the label may be wordInLang("<key>", "<Notify label>") (Spanish for a Spanish reader).
      const asAction = /label:\s*(?:wordInLang\([^)]*\)|["'`][^"'`]*["'`]),\s*onClick:\s*([^\n]*)/.exec(code.slice(Math.max(0, m.index - 80), m.index + 120));
      if (asAction) {
        expect(asAction[1], `${f}: Notify action handler`).toMatch(/^(?:(?:notifyWhenWorkLands|onNotify)\b|.*NOTIFY_SIGNUP_URL)/);
        checked++;
        continue;
      }
      const start = Math.max(before.lastIndexOf("<Button"), before.lastIndexOf("<button"));
      if (start === -1 || before.slice(start).includes("emptyStateCta")) continue; // object-literal CTA: checked below
      const opening = code.slice(start, m.index);
      // JOB-038: the shared end card's "Get job alerts" calls the onAlerts it is handed; the Jobs feed hands it the
      // shared hook (checked below).
      expect(opening, `${f}: Notify button handler`).toMatch(/onClick=\{(?:notifyWhenWorkLands|onNotify|onAlerts)\}/);
      checked++;
    }
    expect(checked).toBeGreaterThanOrEqual(2);
  });

  it("the Jobs feed hands the end card's Get job alerts the shared hook (JOB-038)", () => {
    expect(blankComments(read("src/components/dashboard/BrowseTasksFeed.tsx"))).toMatch(/onAlerts=\{notifyWhenWorkLands\}/);
  });

  it("every onNotify={...} in the app is NOTIFY_SIGNUP_URL (guest) or the shared hook", () => {
    let seen = 0;
    for (const f of sourceFiles()) {
      for (const m of blankComments(read(f)).matchAll(/onNotify=\{([^\n]*)\}\s*$/gm)) {
        seen++;
        // The member end card wraps the shared hook to refresh its "alerts already on" read (12-22).
        if (f.endsWith("src/components/dashboard/JobsEndCard.tsx")) {
          expect(m[1]).toMatch(/^alerts\}/);
          expect(blankComments(read("src/components/dashboard/JobsEndCard.tsx"))).toMatch(/const alerts = \(\) => void onAlerts\(\)/);
          continue;
        }
        expect(m[1], `${f}: onNotify handler`).toMatch(SHARED_HANDLER);
      }
    }
    expect(seen).toBeGreaterThanOrEqual(1);
  });

  it("the guest map's emptyStateCta goes to the notify sign-up, not a bare /signup", () => {
    const code = blankComments(read("src/pages/home/DashboardGuest.tsx"));
    const cta = /emptyStateCta=\{\{[\s\S]*?\}\}/.exec(code);
    expect(cta, "emptyStateCta block").not.toBeNull();
    expect(cta![0]).toMatch(/NOTIFY_SIGNUP_URL/);
    expect(cta![0]).not.toMatch(/["']\/signup["']/);
  });

  it("nothing in the Notify code path reaches the settings tab or an email list", () => {
    for (const rel of ["src/hooks/useNotifyWhenWorkLands.ts", "src/lib/notifyWhenWorkLands.ts"]) {
      const code = blankComments(read(rel));
      expect(code, rel).not.toMatch(/tab=notifications/);
      expect(code, rel).not.toMatch(/email_list|mailing_list|waitlist|newsletter/i);
    }
    const lib = blankComments(read("src/lib/notifyWhenWorkLands.ts"));
    const tables = [...lib.matchAll(/\.from\(\s*["']([^"']+)["']/g)].map((m) => m[1]);
    expect(tables).toEqual(["notification_preferences"]);
  });

  it("the signed-in save turns BOTH push switches on and proves a row was written", () => {
    expect(NOTIFY_PREF_PATCH).toEqual({ push_enabled: true, job_matches: true });
    const lib = blankComments(read("src/lib/notifyWhenWorkLands.ts"));
    expect(lib).toMatch(/onConflict:\s*"user_id"/);
    expect(lib).toMatch(/\.select\(\s*"user_id"\s*\)/);
    expect(lib).toMatch(/if \(error\) throw error/);
  });

  it("signed out: quick sign-up, back to the feed, with a reason the page words", () => {
    const u = new URL(NOTIFY_SIGNUP_URL, "https://x.test");
    expect(u.pathname).toBe("/signup");
    expect(u.searchParams.get("reason")).toBe("notify");
    // FTU-0149 (12-3): back on the feed with ?notify=1, which turns the alerts on once (useNotifyFromSignup).
    expect(u.searchParams.get("redirect")).toBe("/jobs?notify=1");
    expect(notifySignupSubtitle(u.searchParams.get("reason"))).toBe(NOTIFY_SIGNUP_SUBTITLE);
    expect(notifySignupSubtitle(null)).toBeUndefined();
    expect(notifySignupSubtitle("other")).toBeUndefined();
    const signup = blankComments(read("src/pages/auth/Signup.tsx"));
    expect(signup).toMatch(/const subtitle = signupSubtitle\(searchParams\.get\("reason"\), searchParams\.get\("redirect"\)\)/);
    expect(NOTIFY_SIGNUP_SUBTITLE).toMatch(/notified/i);
  });
  it("every outcome of the tap shows a message (no toast channel toastPolicy suppresses)", () => {
    // Owner, on device 2026-10-06: with notifications already allowed iOS shows
    // no prompt, and the confirmation went through toast.success, which
    // src/lib/toastPolicy.ts suppresses, so the tap looked like it did nothing.
    const src = blankComments(readFileSync(join(ROOT, "src/hooks/useNotifyWhenWorkLands.ts"), "utf8"));
    expect(src).not.toMatch(/\btoast\.(success|message|info)\(/);
    expect(src).not.toMatch(/\bsuccessToast\(/);
    expect(src).toMatch(/\btoast\(wordInLang\("jh\.nt\.on", "Job alerts are on\. We'll tell you/);
    expect(src).toMatch(/\btoast\.warning\(wordInLang\("jh\.nt\.blocked", "Job alerts are on/);
    // Q946: Not now in our own rationale ("dismissed") is not a refusal: it never gets the Settings warning.
    expect(src).toMatch(/outcome === "dismissed"\) \{[^}]*\btoast\(wordInLang\("jh\.nt\.later", "Job alerts are on\. You can allow notifications on this device later\."\)\)/);
  });
});
