/**
 * Refund request panel and sheets, audit 12-03 (lane job-11):
 *  JOB-472  an agreed refund our team has to finish never says the money is on its way; a pending one says when.
 *  JOB-464  a settled refund shows the amounts execute-dispute-split stamped, on both sides.
 *  JOB-485  a request the sweep closed tells the asker why, instead of vanishing.
 *  JOB-486 / JOB-491  the come-back line names the person and the time, and stays after the sweep closes it.
 *  JOB-481  agreeing to All of it never says "your pay on the rest".
 *  JOB-482  All of it says what "most" keeps.
 *  JOB-491  the come-back date picker starts today.
 *
 * @mutate src/components/refund/RefundRequestPanel.tsx |   } else if (request.status === "agreed" && !settled && refundAgreementHeld(dispute)) { |   } else if (false) {
 * @mutate src/components/refund/RefundAnswerDialog.tsx | request.refund_scope === "all"\n            ? wordInLang("jw.refund.saidAll" | false\n            ? wordInLang("jw.refund.saidAll"
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement } from "react";
import type { RefundDispute, RefundRequest } from "@/lib/refundRequests";

const s = vi.hoisted(() => ({ request: null as unknown, dispute: null as unknown }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn(), from: vi.fn() } }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/lib/refundRequests", async (orig) => ({
  ...(await orig<typeof import("@/lib/refundRequests")>()),
  fetchLatestRefundRequest: async () => s.request,
  fetchRefundDispute: async () => s.dispute,
}));

import { RefundRequestPanel } from "@/components/refund/RefundRequestPanel";
import { RefundsOnContext } from "@/components/refund/RefundsSwitch";
import { RefundRequestDialog } from "@/components/refund/RefundRequestDialog";
import { comeBackWhen, earliestComeBackDate } from "@/lib/refundRequests";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const POSTER = "p1";
const HELPR = "h1";
const future = new Date(Date.now() + 3 * 86400e3);
const ymd = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit" }).format(future);
const JOB = {
  id: "j1", title: "Assemble a bookshelf", budget: 40, status: "in_progress", payment_status: "escrow", customer_id: POSTER, helper_id: HELPR,
  date_needed: ymd, start_time: "14:00:00", helper_fee_percent: null, helper_fee_flat_cents: null, urgent_fee: 0,
};
const req = (over: Partial<RefundRequest> = {}): RefundRequest => ({
  id: "r1", job_id: "j1", requester_id: POSTER, responder_id: HELPR, refund_scope: "part", amount_cents: 2000, budget_cents: 4000,
  reason: "Two shelves are missing their back panel.", status: "agreed", answer_by: new Date(Date.now() + 86400e3).toISOString(),
  answered_at: new Date().toISOString(), dispute_id: "d1", created_at: new Date().toISOString(), closed_reason: null, ...over,
});
const disp = (over: Partial<RefundDispute> = {}): RefundDispute => ({
  status: "decided", execution_status: "pending", execution_refund_cents: null, execution_helper_cents: null, ...over,
});

function wrap(ui: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <RefundsOnContext.Provider value={true}>{ui}</RefundsOnContext.Provider>
    </QueryClientProvider>,
  );
}
const panel = (userId: string, job: Record<string, unknown> = JOB) =>
  wrap(<RefundRequestPanel job={job as never} userId={userId} otherName={userId === POSTER ? "Jolie Tran" : "Lexi Lane"} feeFallbackPercent={10} expanded />);

beforeEach(() => {
  s.request = null;
  s.dispute = null;
});

describe("JOB-472 an agreed refund says where the money is", () => {
  it("held for our team: says our team finishes it, never 'on its way'", async () => {
    s.request = req();
    s.dispute = disp({ execution_status: "failed" });
    const { container } = panel(POSTER);
    await waitFor(() => expect(container.textContent).toMatch(/Our team needs to finish this refund; the payment stays on hold until then\./));
    expect(container.textContent).not.toMatch(/on its way/);
  });

  it("pending: goes back in the next few minutes, with how long a card takes", async () => {
    s.request = req();
    s.dispute = disp();
    const { container } = panel(POSTER);
    await waitFor(() => expect(container.textContent).toMatch(/refund goes back to how you paid in the next few minutes/));
    expect(container.textContent).toMatch(/Card refunds take 5-10 business days to show\./);
  });
});

describe("JOB-464 a settled refund shows what moved", () => {
  it("the poster sees the refund and the Helpr's pay; the Helpr sees both too", async () => {
    s.request = req();
    s.dispute = disp({ execution_status: "executed", execution_refund_cents: 2000, execution_helper_cents: 1730 });
    const released = { ...JOB, payment_status: "released", status: "completed" };
    let r = panel(POSTER, released);
    await waitFor(() => expect(r.container.textContent).toMatch(/\$20 came back to how you paid/));
    expect(r.container.textContent).toMatch(/Your Helpr was paid \$17\.30 for the rest\./);
    r.unmount();
    r = panel(HELPR, released);
    await waitFor(() => expect(r.container.textContent).toMatch(/\$20 went back to them, and you take home \$17\.30\./));
  });
});

describe("JOB-485 a closed request tells the asker why", () => {
  it("the Helpr changed", async () => {
    s.request = req({ status: "closed", closed_reason: "refund_request_helpr_changed", dispute_id: null });
    const { container } = panel(POSTER);
    await waitFor(() => expect(container.textContent).toMatch(/Your refund request closed because the Helpr on this job changed\./));
  });
  it("the payment is no longer held", async () => {
    s.request = req({ status: "closed", closed_reason: "refund_request_not_held", dispute_id: null });
    const { container } = panel(POSTER);
    await waitFor(() => expect(container.textContent).toMatch(/the payment is no longer held/));
  });
});

describe("JOB-486 / JOB-491 the come-back line", () => {
  it("names the poster and the new time, and stays once the sweep closes the request", async () => {
    const at = comeBackWhen(JOB)!.label;
    s.request = req({ status: "closed", closed_reason: "coming_back", dispute_id: null });
    const { container } = panel(HELPR);
    await waitFor(() => expect(container.textContent).toContain(`Lexi L. accepted. Come back on ${at}, then mark the job done again.`));
  });
});

describe("JOB-481 / JOB-482 / JOB-491 the sheets", () => {
  it("the All-of-it agree toast pays nothing; the come-back date starts today", () => {
    const dialog = readFileSync(resolve(__dirname, "../components/refund/RefundAnswerDialog.tsx"), "utf8");
    // The condition too: without it, the @mutate above (every answer says the "part" words) stayed green.
    expect(dialog).toMatch(/request\.refund_scope === "all"\s*\? wordInLang\("jw\.refund\.saidAll", "Agreed\. \{first\} gets all of it back; you're paid nothing for this job\."/);
    expect(dialog).toContain("min={earliestDate}");
    expect(earliestComeBackDate(new Date("2026-12-17T05:30:00Z"))).toBe("2026-12-16");
  });

  it("All of it says what most keeps", async () => {
    const { fireEvent } = await import("@testing-library/react");
    wrap(<RefundRequestDialog open onOpenChange={() => {}} job={JOB} helperName="Jolie T." userId={POSTER} />);
    fireEvent.click(screen.getByRole("radio", { name: /All of it/ }));
    expect(document.body.textContent).toMatch(/everything except the card cost\./);
  });
});
