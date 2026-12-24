// @mutate src/pages/jobs/jobPage/useCardReconfirm.tsx | const held = isPoster && job?.payment_status === "held"; | const held = job?.payment_status === "held";
/** JOB-110: the poster's job page leads with "Confirm your card" only in a renew-on-Checkout hold's last two days. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const hold = vi.hoisted(() => ({ row: {} as Record<string, unknown>, invoke: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: () => Promise.resolve({ data: [hold.row], error: null }), functions: { invoke: hold.invoke } },
}));
vi.mock("@/lib/openExternalUrl", () => ({ openExternalUrl: vi.fn() }));
import "@/lib/i18n/enJobPoster";
import { useCardReconfirm } from "@/pages/jobs/jobPage/useCardReconfirm";
import { openExternalUrl } from "@/lib/openExternalUrl";

const inHours = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();
const job = { id: "11111111-1111-4111-8111-111111111111", payment_status: "held", category: "yard_work", tax_kind: null, date_needed: inHours(480).slice(0, 10) };
const show = (isPoster = true) => {
  const client = new QueryClient();
  return renderHook(() => useCardReconfirm(job, isPoster), { wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> }).result;
};

describe("Confirm your card (JOB-110)", () => {
  beforeEach(() => { hold.invoke.mockReset(); });
  it("shows the step on a $350 hold ending tomorrow and opens the server's Checkout page", async () => {
    hold.row = { state: "authorized", amount_cents: 35_000, onboarding_fee_cents: 0, capture_before: inHours(30) };
    hold.invoke.mockResolvedValue({ data: { url: "https://checkout.stripe.com/x" }, error: null });
    const r = show();
    await waitFor(() => expect(r.current.step?.label).toBe("Confirm your card"));
    act(() => r.current.step?.go());
    await waitFor(() => expect(openExternalUrl).toHaveBeenCalledWith("https://checkout.stripe.com/x"));
    expect(hold.invoke.mock.calls[0][1].body).toMatchObject({ action: "reconfirm_card_hold", jobId: job.id });
  });
  it.each([[35_000, 90, true], [4_200, 30, true], [35_000, 30, false]])("no step: %i cents, %i h left, poster %s", async (cents, hours, poster) => {
    hold.row = { state: "authorized", amount_cents: cents, onboarding_fee_cents: 0, capture_before: inHours(hours) };
    const r = show(poster);
    await new Promise((done) => setTimeout(done, 30));
    expect(r.current.step).toBeUndefined();
  });
});
