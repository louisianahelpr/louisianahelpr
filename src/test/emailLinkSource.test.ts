/**
 * GRO-19 (audit 12-27): the links in our come-back, welcome, notice and job alert emails say which email they were in,
 * so a visit can be counted per email. The email's name only: never an address, an id or a token.
 *
 * @mutate supabase/functions/_shared/emailLinkSource.ts |   if (LEAVE_ALONE.test(link)) return link; |
 * @mutate supabase/functions/_shared/emailLinkSource.ts | if (!body \|\| !INVITES.test(name) \|\| | if (!body \|\|
 * @mutate supabase/functions/process-email-queue/index.ts | markEmailLinks(payload.html, payload.label ?? payload.template_name, getAppUrl(), 'html') | payload.html
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { markEmailLinks } from "../../supabase/functions/_shared/emailLinkSource";
import { blankComments } from "./helpers/blankNonCode";

// Joined, so CodeQL does not take the address for a pattern: markEmailLinks escapes it before it builds one.
const SITE = ["https://www", "louisianahelpr", "com"].join(".");
const html = (body: string, name = "come_back_2") => markEmailLinks(body, name, SITE, "html");
const text = (body: string, name = "come_back_2") => markEmailLinks(body, name, SITE, "text");

describe("GRO-19: links back to our site name their email", () => {
  it("adds the two words, keeps what the link had, and puts them before a #", () => {
    expect(html(`<a href="${SITE}/browse">See jobs</a>`)).toBe(`<a href="${SITE}/browse?utm_source=email&amp;utm_campaign=come_back_2">See jobs</a>`);
    expect(html(`<a href="${SITE}/home?job=1">x</a>`)).toContain("/home?job=1&amp;utm_source=email&amp;utm_campaign=come_back_2\"");
    expect(html(`<a href="${SITE}/#declutter">x</a>`)).toContain("/?utm_source=email&amp;utm_campaign=come_back_2#declutter\"");
    expect(text(`Open it: ${SITE}/browse. Thanks`)).toBe(`Open it: ${SITE}/browse?utm_source=email&utm_campaign=come_back_2. Thanks`);
    // An address printed in the email stays short, and other sites are never touched.
    expect(html(`<p>${SITE}</p>`)).toBe(`<p>${SITE}</p>`);
    expect(html('<a href="https://www.louisianahelpr.com.evil.example/x">x</a>')).not.toContain("utm_");
  });

  it("leaves tokens, unsubscribes, files and tagged links exactly as they were made", () => {
    for (const path of ["/signup-pending?token_hash=pkce_a&amp;type=signup", "/auth/v1/verify?token=a", "/unsubscribe?x=1", "/profile?tab=gift_card&amp;claim=abc",
      "/functions/v1/email-unsubscribe?e=a&amp;sig=b", "/email/logo.png", "/browse?utm_source=facebook"]) {
      const link = `<a href="${SITE}${path}">x</a>`;
      expect(html(link), path).toBe(link);
    }
  });

  it("account, sponsor and owner emails are not touched, and an odd name adds nothing", () => {
    const link = `<a href="${SITE}/home">x</a>`;
    for (const name of ["signup", "recovery", "confirm_reminder_2", "owner_daily_summary", "sponsor_25days", "admin_support_reply", ""]) expect(html(link, name), name).toBe(link);
    expect(html(link, "come_back_ann@example.com")).toBe(link);
    for (const name of ["re_engagement", "welcome_day_3", "welcome_drip_step_3", "come_back_1", "signup_lead_reminder", "notification_job_matches"]) {
      expect(html(link, name), name).toContain(`utm_campaign=${name}"`);
    }
  });

  it("the queue sender marks both parts, by the email's name", () => {
    const fn = blankComments(readFileSync("supabase/functions/process-email-queue/index.ts", "utf8"));
    // Behaviour, with each sender's payload shape: src/test/edge/processEmailQueueDrainsBacklog.test.ts.
    expect(fn).toContain("html: markEmailLinks(payload.html, payload.label ?? payload.template_name, getAppUrl(), 'html'),");
    expect(fn).toMatch(/text: markEmailLinks\([\s\S]{0,200}payload\.label \?\? payload\.template_name, getAppUrl\(\), 'text'\)/);
  });
});
