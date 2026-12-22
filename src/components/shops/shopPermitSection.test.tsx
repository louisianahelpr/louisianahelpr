/**
 * SHO-422: a renewal sits next to the checked permit it will replace, and the owner reads that the badge stays up while
 * we look at it. The database half is proved in src/test/pglite/shopsPermitRenewal.pglite.mjs.
 *
 * @mutate src/components/shops/ShopPermitSection.tsx |   if (renewing) return t("sed.pm.renewalSent"); |   void renewing;
 */
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { MyPermit } from "@/lib/shops/permits";

const state = vi.hoisted(() => ({ permits: [] as unknown[] }));
vi.mock("@/lib/shops/permits", async (orig) => ({
  ...(await orig<typeof import("@/lib/shops/permits")>()),
  fetchMyPermits: async () => state.permits,
}));
import ShopPermitSection from "./ShopPermitSection";

const permit = (over: Partial<MyPermit>): MyPermit =>
  ({ kind: "food_permit", status: "verified", expires_on: "2099-05-29", review_note: null, sent_at: "2026-12-01T00:00:00Z", expired: false, ...over });
async function lines(permits: MyPermit[]) {
  state.permits = permits;
  const view = render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ShopPermitSection userId="u1" />
    </QueryClientProvider>,
  );
  const out = (await screen.findAllByTestId("shop-permit-row")).map((r) => r.textContent ?? "");
  view.unmount();
  return out;
}

describe("ShopPermitSection", () => {
  it("SHO-422: names both the checked copy and the new one being checked", async () => {
    const [checked, renewal] = await lines([permit({}), permit({ status: "pending", expires_on: "2100-05-29" })]);
    expect(checked).toContain('Your shop shows "Permit on file" until May 29, 2099.');
    expect(renewal).toContain("New copy sent. We're checking it, and your badge stays up while we do.");
  });
  it("SHO-422: a first copy, or one sent after the old one expired, promises no badge", async () => {
    expect((await lines([permit({ status: "pending" })]))[0]).toContain("Sent. We check it within a few days.");
    expect((await lines([permit({ expired: true, expires_on: "2020-01-01" }), permit({ status: "pending" })]))[1]).toContain("Sent. We check it within a few days.");
  });
});
