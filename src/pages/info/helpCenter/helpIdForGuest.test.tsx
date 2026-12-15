/**
 * FTU-0920 (first-time-user audit 12-03, High): Help's ID answers read identityCheckOn(), the signed-in member's switch
 * store, which is false for every signed-out visitor. A guest on /help was told no ID is ever checked while /safety and
 * /terms (useIdCheckOnForViewer) told the same guest it is. HelpCenter now publishes useIdCheckOnForViewer() into
 * helpIdOn(), which the answers read. FTU-0921 / FTU-1527: "How are Helprs verified?" opens with the ID check.
 *
 * @mutate src/pages/info/HelpCenter.tsx |   setHelpIdOn(useIdCheckOnForViewer()); |   setHelpIdOn(useIdCheckOnForViewer() && Boolean(useAuthReady().user));
 * @mutate src/pages/info/helpCenter/helpCenterContent.ts | "Every Helpr verifies a photo ID with Stripe once, | "Helprs may verify a photo ID with Stripe once,
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";

const auth = vi.hoisted(() => ({ user: null as { id: string } | null }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: auth.user, isReady: true }) }));
vi.mock("@/hooks/usePageMeta", () => ({ usePageMeta: () => {} }));
vi.mock("@/lib/guestIdCheckAnswer", () => ({ useGuestIdCheckAnswer: () => null }));
vi.mock("@/hooks/useOnboardingFee", async (orig) => ({ ...(await orig<typeof import("@/hooks/useOnboardingFee")>()), useOnboardingFeeCents: () => 200 }));
vi.mock("@/components/marketing/PublicHeaderPage", () => ({ PublicHeaderPage: ({ children }: { children: ReactNode }) => <main>{children}</main> }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: async () => ({ data: null, error: null }) } } }));

import HelpCenter from "@/pages/info/HelpCenter";
import { FAQ_SECTIONS } from "@/pages/info/helpCenter/helpCenterContent";
import { identityCheckOn, setIdentityCheckLastAnswer, setIdentityCheckOn } from "@/lib/identityCheckSwitch";
import { setHelpIdOn } from "@/pages/info/helpCenter/helpIdViewer";

const answer = (q: string) => FAQ_SECTIONS.flatMap((s) => s.items).find((i) => i.q === q)?.a ?? "";
const BROWSE_Q = "Do I need an account to browse jobs?";
const VERIFIED_Q = "How are Helprs verified?";

afterEach(() => {
  cleanup();
  auth.user = null;
  setIdentityCheckOn(false);
  setIdentityCheckLastAnswer(null);
  setHelpIdOn(true);
});

describe("FTU-0920: a guest on /help is told about the ID check, like /safety and /terms", () => {
  it("guest (member switch store reads false): the answers name the ID check", () => {
    expect(identityCheckOn()).toBe(false);
    setHelpIdOn(false); // a stale value from an earlier page must not survive a guest's render
    render(<MemoryRouter><HelpCenter /></MemoryRouter>);
    expect(answer(BROWSE_Q)).toContain("We ask for your ID once");
    expect(answer(VERIFIED_Q).startsWith("Every Helpr verifies a photo ID with Stripe once")).toBe(true);
  });

  it("a member whose switch answer is off: no ID line", () => {
    auth.user = { id: "m1" };
    setIdentityCheckOn(false);
    setIdentityCheckLastAnswer(false);
    render(<MemoryRouter><HelpCenter /></MemoryRouter>);
    expect(answer(BROWSE_Q)).not.toMatch(/\bID\b/);
    expect(answer(VERIFIED_Q)).not.toMatch(/photo ID/);
  });

  it("FTU-0921: with the check on, 'How are Helprs verified?' leads with it and keeps licenses", () => {
    setHelpIdOn(true);
    const a = answer(VERIFIED_Q);
    expect(a).toMatch(/^Every Helpr verifies a photo ID with Stripe once, when they're first hired and before they can head to your job/);
    expect(a).toContain("You verify yours once too, the first time you send a Helpr an offer.");
    expect(a).toContain("trade licenses and insurance");
    expect(FAQ_SECTIONS.flatMap((s) => s.items).length).toBeGreaterThan(20);
  });
});
