/**
 * Q2478 part 3 / CMP-3 (owner decided 2026-10-29): "Get help now" on every active job opens a message to
 * Louisiana Helpr carrying the job, and promises "We usually answer within a few hours."; Support.tsx's
 * "usually within one business day" changes to match (and Profile's support tab says the same).
 *
 * Renders the REAL GetHelpNow and follows its navigation to /support; pins the job page mount and both
 * support "Message sent" states to the one shared promise.
 *
 * @mutate src/components/jobs/GetHelpNow.tsx | navigate(`/support?topic=message&subject=${encodeURIComponent(subject)}`) | navigate("/support")
 * @mutate src/components/jobs/GetHelpNow.tsx | {lang === "es" ? t("dpr.replyPromise") : SUPPORT_REPLY_PROMISE}</p> | {lang === "es" ? t("dpr.replyPromise") : "We'll get back to you."}</p>
 * CMP-3 on Declutter orders: the same one tap, only while the order needs help.
 * @mutate src/components/jobs/GetHelpNow.tsx |   if (!active) return null; |   void active;
 * @mutate src/components/jobs/GetHelpNow.tsx | (order.status === "paid" \|\| order.status === "handed_over") | order.status !== "refunded"
 * BUY-22 (audit 11-03): it repeated on every order card; it now shows only on an order with a problem open. Every
 * other order has the top bar's help icon (AppTopBar's HelpEntry), so it shows once, where it fits.
 * @mutate src/components/jobs/GetHelpNow.tsx | const active = problemOpen && | const active =
 * @mutate src/lib/supportSubject.ts |   return jobSubject("Help with ", order, "order"); |   return jobSubject("Help with ", order);
 * @mutate src/components/declutter/DeclutterHandoverViews.tsx |       <OrderGetHelpNow order={{ orderId: order.orderId, title, status: order.status }} problemOpen={!!problem} /> | {null}
 * @mutate src/lib/supportSubject.ts |   return jobSubject("Help with ", job); |   return jobSubject("Dispute on ", job);
 * @mutate src/lib/supportTopics.ts | export const SUPPORT_REPLY_PROMISE = "We usually answer within a few hours."; | export const SUPPORT_REPLY_PROMISE = "We usually answer within one business day.";
 * Then (owner 2026-10-31, LEAD-JOBPAGE-LAYOUT): the JOB PAGE's "Get help now" and its reply line came off; help is
 * the top-right icon every back-arrow screen already carries (PageHeader's HelpEntry). Declutter orders keep the button.
 * @mutate src/components/PageHeader.tsx |               {titleActions}\n              <HelpEntry /> |               {titleActions}
 * @mutate src/pages/info/Support.tsx | answer in Messages (Louisiana Helpr Team) and by email. ${SUPPORT_REPLY_PROMISE}`) | answer in Messages (Louisiana Helpr Team) and by email, usually within one business day.`)
 * @mutate src/components/profile/SupportInline.tsx | "Our team will read it and answer in Messages (Louisiana Helpr Team) and by email.")} {wordInLang("acct.help.replyPromise", SUPPORT_REPLY_PROMISE)} | "Our team will review and get back to you soon.")}
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { OrderGetHelpNow } from "@/components/jobs/GetHelpNow";
import { disputeSupportSubject, helpSupportSubject } from "@/lib/supportSubject";
import { SUPPORT_REPLY_PROMISE } from "@/lib/supportTopics";
import { blankComments } from "./helpers/blankNonCode";

const read = (p: string) => blankComments(readFileSync(p, "utf8")).replace(/\s+/g, " ");
const JOB_ID = "3f2a9c1e-7b4d-4e8a-9c1e-7b4d4e8a9c1e";

function Where() {
  const loc = useLocation();
  return <p data-testid="where">{loc.pathname + loc.search}</p>;
}
describe("Get help now on a Declutter order (CMP-3)", () => {
  const ORDER = "9d2c1b0a-7b4d-4e8a-9c1e-7b4d4e8a9c1e";
  const renderOrder = (status: string | null, problemOpen: boolean) =>
    render(
      <MemoryRouter initialEntries={["/declutter"]}>
        <Routes>
          <Route path="/declutter" element={<OrderGetHelpNow order={{ orderId: ORDER, title: "Oak rocking chair", status }} problemOpen={problemOpen} />} />
          <Route path="/support" element={<Where />} />
        </Routes>
      </MemoryRouter>,
    );

  it("a paid order with a problem open: one tap opens /support with the order named, and the same promise", () => {
    renderOrder("paid", true);
    expect(screen.getByText("We usually answer within a few hours.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Get help now" }));
    const url = new URL(screen.getByTestId("where").textContent ?? "", "https://x");
    expect(url.pathname).toBe("/support");
    expect(url.searchParams.get("topic")).toBe("message");
    expect(url.searchParams.get("subject")).toBe('Help with "Oak rocking chair" (order #9d2c1b0a)');
  });

  it("paid or handed over: only while a problem is open on the order (BUY-22: not on every card)", () => {
    for (const status of ["paid", "handed_over"]) {
      const calm = renderOrder(status, false);
      expect(screen.queryByRole("button", { name: "Get help now" }), `${status} no problem`).toBeNull();
      calm.unmount();
      const held = renderOrder(status, true);
      expect(screen.getByRole("button", { name: "Get help now" }), `${status} problem`).toBeTruthy();
      held.unmount();
    }
  });

  // declutter_orders_status_check (20261015042253): every other status the order can hold. An open problem does not
  // bring it back on a refunded (cancelled) order: that order is over.
  it("a refunded, expired, superseded or unpaid order never shows it, problem or not", () => {
    for (const status of ["refunded", "expired", "superseded", "awaiting_payment", null]) {
      for (const problem of [false, true]) {
        const { unmount } = renderOrder(status, problem);
        expect(screen.queryByRole("button", { name: "Get help now" }), `${status} problem=${problem}`).toBeNull();
        unmount();
      }
    }
  });

  it("mounted on the shared order card, outside Details", () => {
    const card = read("src/components/declutter/DeclutterHandoverViews.tsx");
    const mount = card.indexOf("<OrderGetHelpNow order={{ orderId: order.orderId, title, status: order.status }} problemOpen={!!problem} />");
    expect(mount).toBeGreaterThan(card.indexOf("<div ref={bodyRef}"));
    expect(card.slice(mount)).toMatch(/^<OrderGetHelpNow [^>]*\/> <\/article>/);
  });
});

describe("Get help now (Q2478 part 3)", () => {
  it("the owner's promise, word for word", () => {
    expect(SUPPORT_REPLY_PROMISE).toBe("We usually answer within a few hours.");
  });

  it("the help subject and the dispute subject share one builder but say different things", () => {
    expect(helpSupportSubject({ id: JOB_ID, title: null })).toBe("Help with job #3f2a9c1e");
    expect(disputeSupportSubject({ id: JOB_ID, title: "Mow" })).toBe('Dispute on "Mow" (job #3f2a9c1e)');
    expect(helpSupportSubject({ id: JOB_ID, title: "x".repeat(300) }).length).toBeLessThanOrEqual(120);
  });

  it("the job page has no Get help now (help is the header icon), and both support sent states make the same promise", () => {
    const page = read("src/pages/jobs/jobPage/JobPage.tsx");
    expect(page.length).toBeGreaterThan(1000);
    expect(page, "no Get help now on the job page").not.toMatch(/GetHelpNow|SUPPORT_REPLY_PROMISE|Get help now/);
    expect(page, "the page keeps its back-arrow header").toMatch(/<AppPage\b/);
    expect(read("src/components/PageHeader.tsx"), "the back-arrow header carries the help icon").toContain("{titleActions} <HelpEntry />");
    const support = read("src/pages/info/Support.tsx");
    // FTU-0929 (12-3): a member's sent card names Messages and email, with the one shared promise.
    expect(support).toContain("Our team will read it and answer in Messages (Louisiana Helpr Team) and by email. ${SUPPORT_REPLY_PROMISE}`");
    expect(support).not.toMatch(/business day/);
    expect(read("src/components/profile/SupportInline.tsx")).toContain('"Our team will read it and answer in Messages (Louisiana Helpr Team) and by email.")} {wordInLang("acct.help.replyPromise", SUPPORT_REPLY_PROMISE)}');
  });
});
