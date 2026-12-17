/**
 * FTU-0277 (audit 12-16 lane ftu-02): a direct offer tells an unverified poster about the one-time ID check at the start
 * of the flow, with the Hire sheet's own line (FTU-1436), never a button or anything that starts the check.
 */
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

const h = vi.hoisted(() => ({ idFirst: false }));
vi.mock("@/lib/posterIdAtOffer", async (orig) => ({
  ...(await orig<typeof import("@/lib/posterIdAtOffer")>()),
  usePosterIdComesFirst: () => h.idFirst,
}));

import { DirectOfferBanner } from "@/pages/post-job/DirectOfferBanner";
import { posterIdFirstLine } from "@/lib/posterIdAtOffer";

const banner = () => render(<DirectOfferBanner offerToHelperName="Hallie Helper" onCancel={() => {}} responseHours={24} onResponseHoursChange={() => {}} />);

describe("direct offer banner: the ID line", () => {
  it("an unverified poster reads the one ID line, and nothing in it is a control", () => {
    h.idFirst = true;
    banner();
    const line = document.querySelector("[data-direct-offer-id-first]");
    expect(line?.textContent).toBe(posterIdFirstLine());
    expect(line?.querySelector("button, a")).toBeNull();
    expect(screen.queryByRole("button", { name: /verify|ID/i })).toBeNull();
  });
  it("a verified poster (or ID check off) sees no ID words", () => {
    h.idFirst = false;
    banner();
    expect(document.querySelector("[data-direct-offer-id-first]")).toBeNull();
  });
});
