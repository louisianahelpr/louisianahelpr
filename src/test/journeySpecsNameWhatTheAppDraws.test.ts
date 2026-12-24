/**
 * The real-backend journeys look for the words, buttons and test ids the app draws today.
 *
 * e2e-journeys 51059397757 and slow-network 51001544987 (both 2026-12-22) were red for steps that waited on things the
 * app had stopped drawing: the old empty-list line, "Today's hours ended at", a bell in the top bar, "Notifications" on
 * the You tab, Return as the send key, optional fields that now start folded, and a seed account that had become
 * complete. privacy-journey 46988347527 (2026-12-02) pressed the Continue of the form behind the delete dialog. These
 * run nightly at best, so a copy change broke them without a word on the pull request. Each expectation is tied to its
 * source here instead.
 *
 * @mutate e2e/journeys/01-browse.spec.ts | page.getByText("No open jobs right now.") | page.getByText("Nothing today, neighbor.")
 * @mutate src/lib/i18n/enPublic.ts | "pub.guest.emptyTitle": "No open jobs right now." | "pub.guest.emptyTitle": "Nothing today."
 * @mutate e2e/slow-network/slow-network.spec.ts | await waitShowsProgress(t.page, "Send message", () => t.send.click() | await waitShowsProgress(t.page, "Send message", () => t.box.press("Enter")
 * @mutate e2e/journeys/03-account.spec.ts | ["/profile", /^Notification settings/, "Notification settings"] | ["/profile", /^Notifications/, "Notifications"]
 * @mutate e2e/privacy/privacy-requests.spec.ts | await page.getByRole("alertdialog").getByRole("button", { name: "Continue" }).click();\n    await page | await page.getByRole("button", { name: "Continue" }).click();\n    await page
 * @mutate src/components/inbox/InboxButton.tsx | data-testid="top-bar-inbox" | data-testid="top-bar-messages"
 * @mutate src/components/postjob/DetailsSection.tsx | testId="post-job-extras" | testId="post-job-optional"
 * @mutate scripts/audit/prod-seed.mjs | profile: { full_name: null, bio: null | profile: { bio: null
 * @mutate supabase/functions/stripe-webhook/handlers/checkoutSessionCompleted.ts | tab=gift_card&show=received&user=${donorId} | tab=gift_card&user=${donorId}
 * @mutate e2e/prod-gift-card.spec.ts | .toContain("You received a Louisiana Helpr gift card") | .toContain("You received a Helpr credit!")
 * @mutate e2e/prod-lifecycle.spec.ts | basis: "no_job_coordinates" | basis: "within_radius"
 * @mutate e2e/journeys/02-marketplace.spec.ts | waiting: "applied" | waiting: "waiting"
 * @mutate e2e/journeys/02-marketplace.spec.ts | working ? WORKING_CHIP_OF[bucket] : bucket | bucket
 * @mutate src/pages/profile/Profile.tsx | page-measure w-[calc(100%+4px)] -mx-0.5 flex-1 | page-measure w-full mx-auto flex-1
 * @mutate e2e/journeys/profile-tab-shell-parity.spec.ts | .find((c) => c.getBoundingClientRect().width > 0) | .find(() => true)
 * @mutate e2e/journeys/nav-hide-on-scroll.spec.ts | downSteps((await scrollState(page)).max) | 8
 * @mutate e2e/journeys/visual-desktop-fill.spec.ts | .toBeGreaterThan(0);\n\n      const m = | .toBeGreaterThan(-1);\n\n      const m =
 */
import { readFileSync } from "node:fs";
import { readdirSync } from "./helpers/trackedFiles";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { isConsentComplete, isProfileComplete } from "@/components/ProtectedRoute";
import { compactCountdown } from "@/components/job-card/DeadlineCountdown";
import { TAB_TITLES } from "@/pages/profile/types";
import { YOU_ROWS } from "@/components/profile/profileLanding/YouMenu";
import { BUCKET_ORDER, WORKING_CHIPS } from "@/lib/activityBuckets";
import { blankComments } from "./helpers/blankNonCode";

const ROOT = join(__dirname, "..", "..");
const read = (p: string) => blankComments(readFileSync(join(ROOT, p), "utf8"));
const word = (file: string, key: string): string => {
  const m = new RegExp(`"${key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}": "([^"]+)"`).exec(read(file));
  expect(m, `${key} is not in ${file}`).not.toBeNull();
  return m![1];
};

describe("journeys name what the app draws", () => {
  it("the empty job list is read in its own words", () => {
    const line = word("src/lib/i18n/enPublic.ts", "pub.guest.emptyTitle");
    expect(word("src/lib/i18n/enJobsHelpr.ts", "jh.empty.noOpenJobs"), "guest and member say the same line").toBe(line);
    expect(read("e2e/journeys/01-browse.spec.ts")).toContain(`page.getByText("${line}")`);
    const slow = read("e2e/slow-network/slow-network.spec.ts");
    expect(slow).toContain(`page.getByText("${line}", { exact: true })`);
    expect(slow, "the offline check must look for the line that would be the false claim").toContain(`getByText(/${line.replace(/\.$/, "")}/)`);
  });

  it("the end of the available hours and the confirm countdown are read as drawn", () => {
    const ended = word("src/lib/i18n/enJobsHelpr.ts", "jh.a.ended").split("{time}")[0];
    const spec = read("e2e/journeys/time-travel.spec.ts");
    const read5pm = [...spec.matchAll(/\/([A-Z][^/]*?)5:00 PM\//g)].map((m) => m[1]);
    expect(read5pm.length).toBeGreaterThanOrEqual(4);
    expect([...new Set(read5pm)]).toEqual([ended]);
    expect(compactCountdown(9 * 60)).toBe("9h 0m");
    const left = [...spec.matchAll(/\$\{hoursLeft\(\w+\)\}([^\\]*) left\\\\\)/g)].map((m) => m[1]);
    expect(left.length).toBeGreaterThanOrEqual(3);
    expect([...new Set(left)]).toEqual(["h 0m"]);
  });

  it("a message is sent with the Send button, which is what sends on a phone", () => {
    expect(read("src/components/richMessageInput/ComposerField.tsx"), "Return only sends on the desktop website").toContain('if (!desktop || e.key !== "Enter"');
    const name = word("src/lib/i18n/enScreens.ts", "chat.send");
    for (const p of ["e2e/journeys/02-marketplace.spec.ts", "e2e/slow-network/slow-network.spec.ts"]) {
      const spec = read(p);
      expect(spec, p).toContain(`getByRole("button", { name: "${name}", exact: true })`);
      expect(spec, `${p} presses Return in the message box`).not.toMatch(/\bbox\.press\("Enter"\)/);
    }
  });

  it("the You tab's rows and the screens they open carry their titles", () => {
    const spec = read("e2e/journeys/03-account.spec.ts");
    const rows = [...spec.matchAll(/\["(\/profile[^"]*)", \/\^([^/]+)\/, "([^"]+)"\]/g)].map(([, at, row, title]) => ({ at, row, title }));
    expect(rows.length, "the panel list moved").toBeGreaterThanOrEqual(5);
    const titles = Object.values(TAB_TITLES) as string[];
    const landing = YOU_ROWS.map((r) => r.label as string);
    for (const { at, row, title } of rows) {
      expect(titles, `no screen is titled "${title}"`).toContain(title);
      if (at === "/profile") expect(landing.filter((l) => new RegExp(`^${row}`).test(l)), `the You tab has no "${row}" row`).toHaveLength(1);
    }
  });

  it("the top bar's inbox and the Post form's folds are found by ids the app sets", () => {
    const feed = read("e2e/journeys/feed-chrome.spec.ts");
    const ids = new Set([...feed.matchAll(/getByTestId\("(top-bar-(?:inbox|bell))"\)/g)].map((m) => m[1]));
    expect([...ids]).toEqual(["top-bar-inbox"]);
    expect(read("src/components/inbox/InboxButton.tsx")).toContain('data-testid="top-bar-inbox"');
    const folds = /openFold\(page: Page, testId: ([^)]+)\)/.exec(read("e2e/journeys/postJobForm.ts"))![1].match(/post-job-[a-z-]+/g)!;
    expect(folds.length).toBeGreaterThanOrEqual(2);
    const form = read("src/components/postjob/DetailsSection.tsx") + read("src/components/postjob/LogisticsSection.tsx");
    for (const id of folds) expect(form, `no fold is named ${id}`).toContain(`testId="${id}"`);
  });

  it("the delete dialog's Continue is pressed inside the dialog", () => {
    expect(read("src/components/ui/BrandConfirmDialog.tsx")).toContain('<DialogContent role="alertdialog">');
    const presses = read("e2e/privacy/privacy-requests.spec.ts").split("\n").filter((l) => l.includes('name: "Continue"'));
    expect(presses.length).toBeGreaterThanOrEqual(2);
    for (const l of presses) expect(l).toContain('page.getByRole("alertdialog").getByRole("button", { name: "Continue" })');
  });

  it("the incomplete seed account is one the full Complete Profile form is drawn for", () => {
    const seed = read("scripts/audit/prod-seed.mjs");
    const line = seed.split("\n").find((l) => /^\s*incomplete: \{/.test(l))!;
    const own = /profile: \{([^}]*)\}/.exec(line)![1];
    const patch = /const patch = \{([\s\S]*?)\.\.\.\(spec\.profile \?\? \{\}\)/.exec(seed)![1];
    /** The value the seed ends up writing: the account's own line wins over the shared patch. */
    const written = (field: string): string | null => {
      const m = new RegExp(`\\b${field}: ([^,\\n]+)`).exec(own) ?? new RegExp(`\\b${field}: ([^,\\n]+)`).exec(patch);
      return !m || m[1].trim() === "null" ? null : m[1].trim();
    };
    const profile = {
      full_name: written("full_name"),
      location: written("location"),
      terms_accepted_at: written("terms_accepted_at"),
      date_of_birth: written("date_of_birth"),
      accepted_terms_at: null,
      age_attested_at: null,
    } as unknown as Parameters<typeof isProfileComplete>[0];
    const user = { app_metadata: { provider: "email" } } as unknown as Parameters<typeof isProfileComplete>[1];
    expect(isConsentComplete(profile, user), "without a consent record the shorter consent step is drawn instead").toBe(true);
    expect(isProfileComplete(profile, user), "a complete profile is sent on, and the form is never drawn").toBe(false);
    expect(written("bio")).toBeNull();
    expect(written("location")).toBeNull();
  });

  it("the gift recipient's notice is looked up by the title and link the webhook writes", () => {
    const hook = read("supabase/functions/stripe-webhook/handlers/checkoutSessionCompleted.ts");
    const at = hook.indexOf("user_id: recipientId,");
    expect(at, "the webhook no longer notifies a registered recipient").toBeGreaterThan(-1);
    const notice = hook.slice(at, hook.indexOf("});", at));
    const title = /title: "([^"]+)"/.exec(notice)![1];
    const link = /link: `([^`]+)`/.exec(notice)![1];
    expect(link).toContain("${donorId}");
    const spec = read("e2e/prod-gift-card.spec.ts");
    expect(spec).toContain(`encodeURIComponent(\`${link.replace("${donorId}", "${donor.user.id}")}\`)`);
    expect(spec).toContain(`.toContain("${title}")`);
  });

  it("the money loop reads an arrival as the server records it, with and without job coordinates", () => {
    // The live body is the newest migration that defines the function.
    const defines = readdirSync(join(ROOT, "supabase/migrations"))
      .filter((f) => f.endsWith(".sql"))
      .sort()
      .map((f) => `supabase/migrations/${f}`)
      .filter((p) => /CREATE OR REPLACE FUNCTION public\.mark_helper_arrival\(/i.test(readFileSync(join(ROOT, p), "utf8")));
    expect(defines.length).toBeGreaterThan(0);
    const live = readFileSync(join(ROOT, defines[defines.length - 1]), "utf8");
    const spec = read("e2e/prod-lifecycle.spec.ts");
    const basis = /basis: "([^"]+)"/.exec(spec)![1];
    expect(live, "the server no longer answers with this basis").toContain(`'${basis}'`);
    const branch = /if \([^)]*latitude === null[^)]*\) \{([\s\S]*?)\} else \{([\s\S]*?)\}/.exec(spec);
    expect(branch, "the arrival step no longer tells the two kinds of job apart").not.toBeNull();
    expect(branch![1]).toMatch(/verified: false/);
    expect(branch![1]).toMatch(/poster_confirmation_required: true/);
  });

  it("the marketplace chain presses the chips each Jobs tab draws", () => {
    const spec = read("e2e/journeys/02-marketplace.spec.ts");
    const body = /const WORKING_CHIP_OF[^=]*= \{([^}]*)\}/.exec(spec)![1];
    const map = Object.fromEntries([...body.matchAll(/(\w+): "(\w+)"/g)].map((m) => [m[1], m[2]]));
    expect(Object.keys(map).sort()).toEqual(BUCKET_ORDER.filter((b) => b !== "cancelled").sort());
    for (const chip of Object.values(map)) expect(WORKING_CHIPS as readonly string[]).toContain(chip);
    expect(new Set(Object.values(map)).size).toBe(4);
    expect(spec).toContain('[data-status-box="${working ? WORKING_CHIP_OF[bucket] : bucket}"]');
  });

  it("the You landing starts on the same edge as the other You tabs, and the parity journey measures drawn content", () => {
    const side = /`relative overflow-auto px-([\d.]+) /.exec(read("src/components/PullToRefreshWrapper.tsx"))![1];
    const landing = /className="(page-measure [^"]*)"/.exec(read("src/pages/profile/Profile.tsx"))![1].split(" ");
    expect(landing, "the landing keeps the wrapper's side room as extra gutter").toContain(`-mx-${side}`);
    expect(landing).toContain(`w-[calc(100%+${Number(side) * 8}px)]`);
    expect(landing).not.toContain("w-full");
    expect(landing).not.toContain("mx-auto");
    const spec = read("e2e/journeys/profile-tab-shell-parity.spec.ts");
    expect(spec).toContain(".find((c) => c.getBoundingClientRect().width > 0)");
    expect(spec).not.toContain("panel?.firstElementChild");
  });

  it("scroll journeys stop short of the end, and the desktop reading waits for content", () => {
    const nav = read("e2e/journeys/nav-hide-on-scroll.spec.ts");
    const downs = [...nav.matchAll(/await wheel\(page, 120, (.+)\);/g)].map((m) => m[1]);
    expect(downs.length).toBeGreaterThanOrEqual(2);
    for (const d of downs) expect(d, "a fixed scroll can hit the end, where the dock returns").toMatch(/^downSteps\(/);
    const fill = read("e2e/journeys/visual-desktop-fill.spec.ts");
    const q = "h1, h2, .container, [class*='max-w-'], article, section";
    expect(fill.split(q).length - 1, "the wait and the reading use one selector").toBe(2);
    expect(fill).toMatch(/\.poll\([\s\S]*\.toBeGreaterThan\(0\);\s*const m = await page\.evaluate/);
  });
});
