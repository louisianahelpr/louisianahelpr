/**
 * Whole-app audit 11-10, Builder 2 easy batch.
 *
 * F486: the bell's "Repost" pill went to anyone whose `warning` row had "cancelled" in its title, a poster-only
 * action handed to the Helpr of a Declutter seller-fault cancel ("Job cancelled" via declutter_notify to helper_id),
 * to a seller ("Order cancelled", "Preorder cancelled") and to a buyer ("Custom order cancelled"). Repost now
 * reaches only the rows that only ever reach the poster; the rest get "View" when they know where to go.
 * F240: the sponsor thank-you offered "Add to calendar" with no date to add when the brand chose "Any day".
 * F260t: the hire town page's "See Helprs in <town>" read as plain text; it is the secondary button it always was.
 * F485: Delete account sat 4px under Log out; a divider and 32px keep a thumb meant for Log out off it.
 *
 * @mutate src/components/notificationPanel/quickActions.ts |   if (n.title === "Job auto-cancelled") { |   if (n.type === "warning" \|\| n.title === "Job auto-cancelled") {
 * @mutate src/components/notificationPanel/quickActions.ts |   if (n.type === "warning" \|\| n.type === "job_update") { |   if (n.type === "job_update") {
 * @mutate src/components/NotificationPanelView.tsx |                               const action = quickActionFor(n, destinationOf, t("notif.postAgain"), t("notif.seeApplicants"), t("notif.view")); |                               const action = n.type === "expired" ? { label: "Repost", href: "/post-job" } : null;
 * @mutate src/components/sponsor/ClaimSection.tsx |           <p className="lh25-thanks-body" data-testid="sponsor-thanks-days-note">{C.thankYou.daysNote}</p> |           {done.anyDay ? null : <a href="data:text/calendar,">Add to calendar</a>}
 * @mutate src/pages/info/HireTownPage.tsx |           <Button asChild variant="outline" size="default" className="rounded-full w-full sm:w-auto"> |           <p className="text-ds-15">
 * @mutate src/components/profile/profileLanding/YouMenu.tsx |         <div className="mt-8 border-t border-border pt-4" data-delete-account-apart=""> |         <div data-delete-account-apart="">
 */
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { blankComments } from "@/test/helpers/blankNonCode";
import { quickActionFor } from "@/components/notificationPanel/quickActions";

const ROOT = resolve(__dirname, "../..");
const src = (p: string) => blankComments(readFileSync(resolve(ROOT, p), "utf8"));
const toJob = () => "/jobs/j1";
const nowhere = () => null;
const row = (type: string, title: string, message: string) => ({ type, title, message });

describe("F486: the bell's Repost pill reaches only the poster", () => {
  it("the rows that only the poster gets keep their poster pill (JOB-409: live titles and types)", () => {
    // auto-expire-jobs: title "Job auto-cancelled", type job_updates, link /post-job?rebook=<id>; its words say "expired".
    const rebook = () => "/post-job?rebook=j1";
    expect(quickActionFor(row("job_updates", "Job auto-cancelled", '"Rake" expired: the scheduled time passed with no Helpr hired. You can repost anytime.'), rebook)).toEqual({ label: "Post again", href: "/post-job?rebook=j1" });
    // FTU-0242 (audit 12-16): the same notice titled "Your job expired" from now on; the Helpr's "Job expired" stays View.
    expect(quickActionFor(row("job_updates", "Your job expired", '"Rake" expired: the scheduled time passed with no Helpr hired. You can repost anytime.'), rebook)).toEqual({ label: "Post again", href: "/post-job?rebook=j1" });
    expect(quickActionFor(row("expired", "Job expired", "x"), rebook)?.label).not.toBe("Post again");
    // helper_cancel_booking: "Your Helpr cancelled", type warning, link /posts?job=<id>. The job is open again and still paid for.
    const toPost = () => "/posts?job=j1";
    expect(quickActionFor(row("warning", "Your Helpr cancelled", '"Rake": your Helpr cancelled.'), toPost)).toEqual({ label: "See applicants", href: "/posts?job=j1" });
    expect(quickActionFor(row("job_updates", "Your Helpr cancelled", '"Rake": your Helpr cancelled.'), nowhere)).toEqual({ label: "See applicants", href: "/posts" });
  });

  it("a Helpr's, seller's or buyer's warning cancel row gets View, never Repost", () => {
    const theirs = [
      // declutter_notify(j.helper_id, 'warning', 'Job cancelled', ...) in 20261109211412
      row("warning", "Job cancelled", '"Pickup for Hallie" was cancelled: on the Declutter order it was booked for, the seller did not show.'),
      row("warning", "Order cancelled", "Your order for \"Lamp\" was cancelled."),
      row("warning", "Preorder cancelled", "The preorder for \"Lamp\" was cancelled."),
      row("warning", "Custom order cancelled", "Your custom order was cancelled."),
      // notify_on_job_update's Helpr copy (helprCancelCopy.ts)
      row("warning", "Job cancelled", '"Move a dresser" was cancelled by our team.'),
    ];
    expect(theirs).toHaveLength(5);
    for (const n of theirs) {
      expect(quickActionFor(n, toJob), n.title).toEqual({ label: "View", href: "/jobs/j1" });
      expect(quickActionFor(n, nowhere), n.title).toBeNull();
    }
  });

  it("a job_update that mentions a cancel still gets View; quiet rows get nothing", () => {
    expect(quickActionFor(row("job_update", "Update", "The job was cancelled."), toJob)).toEqual({ label: "View", href: "/jobs/j1" });
    expect(quickActionFor(row("message", "New message", "hi"), toJob)).toBeNull();
    expect(quickActionFor(row("warning", "Payment failed", "Your card was declined."), toJob)).toBeNull();
  });

  it("the panel picks its pill through quickActionFor", () => {
    const panel = src("src/components/NotificationPanelView.tsx");
    expect(panel).toContain('const action = quickActionFor(n, destinationOf, t("notif.postAgain"), t("notif.seeApplicants"), t("notif.view"));');
    expect(panel).not.toMatch(/label: "Repost"/);
  });
});

describe("F240: no Add to calendar for a brand that chose Any day", () => {
  // Area 11b M10 (owner rule 11-17: don't confirm sponsors' days yet) took the link away for every brand, so no
  // brand, Any day or not, is handed a calendar entry for a day that may still move.
  it("the thank-you offers no calendar link at all", () => {
    const s = src("src/components/sponsor/ClaimSection.tsx");
    expect(s).toContain("C.thankYou.daysNote");
    expect(s).not.toMatch(/text\/calendar|Add to calendar|addToCalendar/);
  });
});

describe("F260t: See Helprs in <town> is a secondary button", () => {
  it("renders as an outline Button that is still the link", async () => {
    vi.doMock("@/hooks/useAgeGate", () => ({ useAgeGate: () => ({ gate: (_k: string, f: () => void) => f, gatedProps: () => ({}) }) }));
    vi.doMock("@/hooks/usePageMeta", () => ({ usePageMeta: () => {} }));
    vi.doMock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: null, profile: null, isLoading: false }) }));
    vi.doMock("@/components/marketing/PublicHeaderPage", () => ({ PublicHeaderPage: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
    // V-154 (fix queue Q3-17 review): the lazy Helprs block reads find_helprs; here it draws nothing and stays offline.
    vi.doMock("@/pages/info/hireTown/TownHelprs", () => ({ default: () => null }));
    const { default: HireTownPage } = await import("@/pages/info/HireTownPage");
    render(
      <MemoryRouter initialEntries={["/hire/yard-work/new-iberia"]}>
        <Routes><Route path="/hire/:service/:town" element={<HireTownPage />} /></Routes>
      </MemoryRouter>,
    );
    const link = screen.getByRole("link", { name: "See Helprs in New Iberia" });
    expect(link).toHaveAttribute("href", "/helprs?town=New%20Iberia");
    expect(link.className).toMatch(/\bborder\b|outline/);
    expect(link.className).not.toContain("link-standard");
    // Design audit 11-17 #13: the same size as "Post a job" beside it.
    const post = screen.getByRole("link", { name: "Post a job" });
    expect(link.className.match(/\bh-\S+|min-h-\S+|text-ds-\d+/g)).toEqual(post.className.match(/\bh-\S+|min-h-\S+|text-ds-\d+/g));
    expect(document.querySelectorAll("[data-town-step-n]").length).toBe(3);
  });
});

describe("F485: Delete account sits apart from Log out", () => {
  it("a divider and top margin wrap the Delete button, which itself stays a quiet text button", () => {
    const s = src("src/components/profile/profileLanding/YouMenu.tsx");
    const wrap = s.indexOf('data-delete-account-apart=""');
    expect(wrap).toBeGreaterThan(0);
    const openTag = s.slice(s.lastIndexOf("<div", wrap), s.indexOf(">", wrap));
    expect(openTag).toMatch(/\bmt-8\b/);
    expect(openTag).toMatch(/\bborder-t\b/);
    expect(openTag).toMatch(/\bpt-4\b/);
    const del = s.slice(wrap, s.indexOf("Delete account", wrap));
    expect(del).toContain('data-testid="profile-delete-account"');
  });
});
