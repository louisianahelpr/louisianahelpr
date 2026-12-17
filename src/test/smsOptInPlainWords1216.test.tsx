/**
 * First-time audit 12-03, /sms-opt-in (fixed 12-16):
 *   V-653 the body is a reading column (since the FTU train: the shared 760px NARROW_COLUMN, lined up with the header, FTU-0965) and each example picture shows at phone size (375px), not 576px.
 *   V-654 the menu path is said in the lead and step 1 only; the checkbox words are quoted once under their own heading.
 *   V-655 plain words: "check the box" (not "tick"), "you" (not "Signed-in members ... they"), the button name quoted.
 *   V-656 the legal line is one sentence, each link opening its text-message section of the Terms and the Privacy Policy.
 * The Twilio-required sentences stay (src/prerender/staticPages.tsx STATIC_PAGE_MUST_SAY, staticPagesRawHtml.test.ts).
 *
 * @mutate src/pages/info/SmsOptInBody.tsx | ${NARROW_COLUMN} page-measure mx-auto | page-measure mx-auto
 * @mutate src/pages/info/SmsOptInBody.tsx | <Link to="/terms/full#sms-terms" | <Link to="/terms/full"
 * @mutate src/pages/info/legal/TermsSection.tsx |         anchorId="sms-terms"\n |
 * @mutate src/pages/info/legal/PrivacySection.tsx |         anchorId="text-messages"\n |
 */
import { describe, expect, it, afterEach } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { SmsOptInBody } from "@/pages/info/SmsOptInBody";
import { renderStaticPages } from "@/prerender/staticPages";

afterEach(cleanup);

describe("/sms-opt-in in plain words", () => {
  it("V-653: a reading column and phone-size examples", () => {
    const { container } = render(<MemoryRouter><SmsOptInBody /></MemoryRouter>);
    expect((container.firstElementChild as HTMLElement).className.split(/\s+/)).toContain("max-w-[760px]");
    const frames = [...container.querySelectorAll("[data-sms-example]")];
    expect(frames).toHaveLength(2);
    for (const f of frames) expect(f.className.split(/\s+/)).toContain("max-w-[375px]");
  });

  it("V-654/V-655: no jargon, no third person, the path said twice at most, the consent words once with a heading", () => {
    const { container } = render(<MemoryRouter><SmsOptInBody /></MemoryRouter>);
    const text = container.textContent ?? "";
    expect(text).not.toMatch(/\btick|\bticks|unticked|Signed-in members|the member/);
    expect(text.split("Notifications › Text alerts").length - 1).toBeLessThanOrEqual(2);
    expect(screen.getByText("Exact wording of the checkbox")).toBeTruthy();
    expect(text).not.toContain("The box reads");
    expect(container.querySelectorAll("[data-sms-consent-text]")).toHaveLength(1);
    expect(screen.getAllByRole("listitem")[2].querySelector("strong")?.textContent).toBe("“Turn on text alerts”");
  });

  it("V-656: one sentence, links to the two text-message sections, and those sections carry the ids", () => {
    const { container } = render(<MemoryRouter><SmsOptInBody /></MemoryRouter>);
    expect(container.textContent).toContain("Read the text-message sections of our Terms of Service and Privacy Policy.");
    expect(container.textContent).not.toMatch(/\(SMS Terms\)|\(Text messages\)/);
    // The same full-text render the build prerenders for /terms/full and /privacy/full.
    const pages = renderStaticPages();
    expect(pages["/terms/full"]).toMatch(/id="sms-terms"[^>]*>[\s\S]*?SMS Terms/);
    expect(pages["/privacy/full"]).toMatch(/id="text-messages"[^>]*>[\s\S]*?Text messages/);
  });
});
