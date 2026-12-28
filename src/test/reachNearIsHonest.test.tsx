/**
 * GRO-03 (audit 12-27): after paying, a New Orleans poster read "Sent to 217 Helprs near you" when 1 of them was within 30
 * miles. The page now says how many were told, and how many of those are within 30 miles, or nothing about near.
 *
 * @mutate src/hooks/useJobReachNear.ts | ask && near !== null ? Math.min(near, reach!) : null | ask ? reach : null
 * @mutate src/pages/post-job/PaymentWhatsNext.tsx | near !== null ? t("postJob.ret.nextReachNear", { n: reach, near }) | false ? ""
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";

const h = vi.hoisted(() => ({ answers: {} as Record<string, { data: unknown; error: unknown }>, asked: [] as string[] }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: async (n: string) => { h.asked.push(n); return h.answers[n]; } } }));

import { PaymentWhatsNext } from "@/pages/post-job/PaymentWhatsNext";

const show = (reach: number, near: { data: unknown; error: unknown }) => {
  h.asked.length = 0;
  h.answers = { get_job_match_reach: { data: reach, error: null }, get_job_match_reach_near: near };
  render(<PaymentWhatsNext jobId="j1" cardHold={null} />);
};
const line = () => document.querySelector("[data-payment-reach]")?.textContent ?? null;
afterEach(cleanup);

describe("GRO-03: near is counted, never assumed", () => {
  it("says both numbers, 0 included", async () => {
    show(217, { data: 1, error: null });
    await waitFor(() => expect(line()).toBe("Sent to 217 Helprs so far. Within 30 miles: 1."));
    cleanup();
    show(217, { data: 0, error: null });
    await waitFor(() => expect(line()).toBe("Sent to 217 Helprs so far. Within 30 miles: 0."));
  });

  it("not known (no place on the job, not deployed yet) says nothing about near", async () => {
    for (const near of [{ data: null, error: null }, { data: null, error: { code: "PGRST202", message: "x" } }]) {
      show(217, near);
      await waitFor(() => expect(h.asked).toContain("get_job_match_reach_near"));
      await new Promise((r) => setTimeout(r, 10));
      expect(line()).toBe("Sent to 217 Helprs so far.");
      cleanup();
    }
  });

  it("nobody reached yet: no line and no second question", async () => {
    show(0, { data: 5, error: null });
    await screen.findByText("What happens next");
    await new Promise((r) => setTimeout(r, 10));
    expect(line()).toBeNull();
    expect(h.asked).toEqual(["get_job_match_reach"]);
  });
});
