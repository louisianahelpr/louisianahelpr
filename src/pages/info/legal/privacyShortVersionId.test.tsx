/**
 * Audit 2026-10-28 P5-3: the Privacy Policy's short version said "We collect … name, email, phone, ID, location" while
 * ID checks were switched off, so it read as if every member hands over an ID. The short version names ID as optional
 * ("if you choose to verify it") while the switch is off.
 *
 * L003 (landing audit 11-09, High): with the switch ON for everyone (prod, 11-09) a SIGNED-OUT visitor still read "if
 * you choose to verify it" (the member's own switch answer is false signed out), and "when we ask for it" never said
 * the real rule. Now the line follows the switch for THIS viewer (useIdCheckOnForViewer: a guest reads whether
 * identity_check is open to everyone) and, while it is on, states the owner's rule (OWNER-DECISIONS.md, 10-30): a photo
 * ID, checked once per account, at the first job posted, hire or delivery, listing or purchase. The Terms short version
 * says the same (src/test/legalIdOncePerAccount.test.tsx).
 *
 * @mutate src/pages/info/legal/PrivacySection.tsx | ...(idCheckOn ? [`We also ask for ${ID_ONCE_PER_ACCOUNT}.`] : []), | ...[`We also ask for ID, if you choose to verify it.`],
 * @mutate src/lib/useIdCheckOnForViewer.ts |   if (!user) return guestAnswer ?? ID_CHECK_BEFORE_ANSWER; |   if (!user) return memberAnswer ?? false;
 * @mutate src/lib/useIdCheckOnForViewer.ts | ID_CHECK_BEFORE_ANSWER = false; | ID_CHECK_BEFORE_ANSWER = true;
 */
import { afterEach, describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const state = vi.hoisted(() => ({ signedIn: false, open: new Set<string>(), guest: null as boolean | null }));
vi.mock("@/lib/guestIdCheckAnswer", () => ({ useGuestIdCheckAnswer: () => state.guest, readGuestIdCheckAnswer: async () => state.guest }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: state.signedIn ? { id: "u1" } : null, isReady: true }) }));
vi.mock("@/components/landing/useSectionsOpen", () => ({ useSectionsOpen: () => ({ open: state.open, settled: true, failed: false }) }));
vi.mock("@/lib/haptics", () => ({ hapticError: vi.fn(), hapticLight: vi.fn() }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: vi.fn() } }));

import { PrivacyContent } from "./PrivacySection";
import { setIdentityCheckLastAnswer, setIdentityCheckOn } from "@/lib/identityCheckSwitch";

function collectLine(): string {
  render(
    <MemoryRouter>
      <PrivacyContent />
    </MemoryRouter>,
  );
  const shortCard = screen.getByText("The short version").closest("div.rounded-\\[20px\\]") as HTMLElement;
  expect(shortCard).toBeTruthy();
  const items = [...shortCard.querySelectorAll("li")].map((li) => li.textContent ?? "");
  expect(items.length).toBeGreaterThan(2);
  // V-615/V-617 (audit 12-16): with the check on, the ID rule is its own bullet right after the collect line, so the
  // "collect line" read here is the two together (the rule is still stated in the short version, word for word).
  const at = items.findIndex((t) => /We collect/.test(t));
  expect(at).toBeGreaterThanOrEqual(0);
  const next = items[at + 1] ?? "";
  return /^We also ask for /.test(next) ? `${items[at]} ${next}` : items[at];
}

// Owner 2026-11-20: Declutter (list, buy) never asks for the ID check.
const RULE = /a photo ID, checked once per account: the first time you send a Helpr an offer, get hired or take a delivery(?!, list)/;

describe("Privacy short version: the ID line says the real rule for whoever reads it", () => {
  afterEach(() => {
    cleanup();
    setIdentityCheckOn(false);
    setIdentityCheckLastAnswer(null);
    state.signedIn = false;
    state.guest = null;
    state.open = new Set();
  });

  it("switch off (member): ID only if you choose to verify it", () => {
    state.signedIn = true;
    // The member's real answer is in (IdentityCheckMount publishes both); before it, the line holds the pre-session
    // wording (page settle 11-15, src/pages/info/legal/termsIdLineHoldsUntilAnswer.test.tsx).
    setIdentityCheckLastAnswer(false);
    const collect = collectLine();
    expect(collect).toMatch(/\bID, if you choose to verify it\b/);
    expect(collect).not.toMatch(RULE);
    // The full policy keeps its identity-verification section. Its rows are collapsed until opened, so read the source.
    expect(readFileSync(resolve(__dirname, "PrivacySection.tsx"), "utf8")).toMatch(/Identity verification:/);
  });

  it("switch on (member): one photo ID check per account, and when", () => {
    state.signedIn = true;
    setIdentityCheckOn(true);
    setIdentityCheckLastAnswer(true);
    const collect = collectLine();
    expect(collect).toMatch(RULE);
    expect(collect).not.toMatch(/choose to verify/);
  });

  it("L003: a signed-out visitor reads the same rule once the switch is known to be on for everyone", () => {
    state.guest = true;
    state.open = new Set(["identity_check", "declutter"]);
    const collect = collectLine();
    expect(collect).toMatch(RULE);
    expect(collect).not.toMatch(/choose to verify/);
  });

  it("a signed-out visitor before the switch is read, or while it is off: ID only if you choose to verify it", () => {
    for (const answer of [null, false]) {
      state.guest = answer;
      const collect = collectLine();
      expect(collect).toMatch(/\bID, if you choose to verify it\b/);
      expect(collect).not.toMatch(RULE);
      cleanup();
    }
  });
});
