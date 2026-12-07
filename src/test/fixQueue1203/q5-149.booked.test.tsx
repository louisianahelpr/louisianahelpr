/**
 * Fix queue 1203, packet Q5-149. FTU-0542: the 30-minute rule before "Mark it done" is said up front, on the
 * "You're booked" card (waiting out the decline window, and after Confirm), in English and Spanish, not first met
 * as a greyed-out button on site.
 *
 * @mutate src/components/jobs/InstantBookingCard.tsx |         {(outcome === "confirmed" \|\| outcome === "booked_now") && ( |         {false && (
 * @mutate src/components/jobs/InstantBookingCard.tsx |         <p data-done-floor-rule="" className="text-ds-14 text-muted-foreground">{t("jh.ib.doneAfter30")}</p>\n      </div>\n      <p data-instant-countdown |       </div>\n      <p data-instant-countdown
 * @mutate src/lib/i18n/esJobsHelpr.ts | "Puede marcarlo como hecho 30 minutos después de llegar." | "Puede marcarlo como hecho después de llegar."
 */
import { describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

vi.mock("@/lib/cardHoldCapture", () => ({
  withCardHoldCapture: async () => ({ data: null, error: null }),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: () => Promise.resolve({ data: null, error: null }), from: vi.fn() },
}));

import { InstantBookingCard } from "@/components/jobs/InstantBookingCard";
import { enJobsHelpr } from "@/lib/i18n/enJobsHelpr";
import { esJobsHelpr } from "@/lib/i18n/esJobsHelpr";

const JOB = "00000000-0000-0000-0000-0000000000b1";
const NOW = Date.parse("2026-11-03T15:00:00Z");
const RULE = "You can mark it done 30 minutes after you arrive.";

function wrap(node: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter>{node}</MemoryRouter></QueryClientProvider>);
}

describe("Q5-149 FTU-0542: the booked card says the 30-minute rule up front", () => {
  it("FTU-0542: English and Spanish copy say 30 minutes after arriving", () => {
    expect(enJobsHelpr["jh.ib.doneAfter30"]).toBe(RULE);
    expect(esJobsHelpr["jh.ib.doneAfter30"]).toBe("Puede marcarlo como hecho 30 minutos después de llegar.");
  });

  it("FTU-0542: the 'You're booked' card shows the rule while the decline window is open", () => {
    const until = new Date(NOW + 90 * 60_000).toISOString();
    const { unmount } = wrap(<InstantBookingCard jobId={JOB} title="Mow the yard" declineUntil={until} now={NOW} />);
    expect(screen.getByText(RULE)).toBeTruthy();
    unmount();
  });

  it("FTU-0542: after Confirm, the 'You're booked' outcome still says it", async () => {
    const until = new Date(NOW + 90 * 60_000).toISOString();
    wrap(<InstantBookingCard jobId={JOB} title="Mow the yard" declineUntil={until} now={NOW} />);
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    const status = await screen.findByRole("status");
    expect(status.getAttribute("data-instant-outcome")).toBe("confirmed");
    expect(status.textContent).toContain(RULE);
  });
});
