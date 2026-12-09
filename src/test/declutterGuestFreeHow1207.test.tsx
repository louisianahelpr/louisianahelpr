/**
 * Exec review 12-07 E10: a guest on a FREE Declutter item saw only "Sign up to ask for it"; nothing said that asking
 * is a request and the giver picks who gets it (members read it in free.rulesLine). One quiet line sits in the price
 * block for a guest on a free item, with the giver's first name from the guest read the page already makes. A paid
 * item and a member never get it. Never under the sticky button (polish audit 11-27 #5).
 *
 * @mutate src/components/declutter/DeclutterItemView.tsx | {free && canAct && !user && !signedOutOwner && <DeclutterGuestFreeHow | {false && canAct && !user && !signedOutOwner && <DeclutterGuestFreeHow
 * @mutate src/components/declutter/DeclutterGuest.tsx |   const giver = name.data?.trim() \|\| gw("g.theGiver"); |   const giver = gw("g.theGiver");
 */
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { blankComments } from "@/test/helpers/blankNonCode";

const st = vi.hoisted(() => ({ name: "Lexi" as string | null, calls: [] as string[] }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: (fn: string) => {
      st.calls.push(fn);
      return Promise.resolve({ data: fn === "declutter_guest_seller_first_name" ? st.name : null, error: null });
    },
  },
}));

import { DeclutterGuestFreeHow } from "@/components/declutter/DeclutterGuest";

afterEach(() => { cleanup(); st.calls = []; });

const wrap = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter><DeclutterGuestFreeHow itemId="43e6f8f0-7c96-416e-be5c-01767e6ff4c9" /></MemoryRouter>
    </QueryClientProvider>,
  );

describe("E10 a guest on a free item reads how asking works", () => {
  it("names the giver: asking is free and they pick, not first come, first served", async () => {
    st.name = "Lexi";
    wrap();
    expect(await screen.findByText("Free to ask. Lexi picks who gets it, so it’s not first come, first served.")).toBeTruthy();
    expect(st.calls).toEqual(["declutter_guest_seller_first_name"]);
  });

  it("falls back to 'The giver' with no name, and never mentions ID or fees", async () => {
    st.name = null;
    const { container } = wrap();
    expect(await screen.findByText("Free to ask. The giver picks who gets it, so it’s not first come, first served.")).toBeTruthy();
    expect(container.textContent).not.toMatch(/\bID\b|fee/i);
  });

  it("the item page shows it only to a guest on a free item, in the price block", () => {
    const src = blankComments(readFileSync("src/components/declutter/DeclutterItemView.tsx", "utf8"));
    const hits = src.match(/<DeclutterGuestFreeHow\b/g) ?? [];
    expect(hits.length).toBe(1);
    expect(hits.length).toBeGreaterThan(0);
    expect(src).toContain("{free && canAct && !user && !signedOutOwner && <DeclutterGuestFreeHow itemId={it.id} />}");
    // In the price block (after the chips row), not inside the sticky guest bar.
    const chips = src.indexOf('data-item-chips=""');
    const line = src.indexOf("<DeclutterGuestFreeHow");
    expect(chips).toBeGreaterThan(0);
    expect(line).toBeGreaterThan(chips);
    expect(line - chips).toBeLessThan(1200);
    const guestSrc = blankComments(readFileSync("src/components/declutter/DeclutterGuest.tsx", "utf8"));
    const join = guestSrc.slice(guestSrc.indexOf("export function DeclutterGuestJoin"));
    expect(join.slice(0, join.indexOf("\n}\n"))).not.toContain("g.freeHow");
  });
});
