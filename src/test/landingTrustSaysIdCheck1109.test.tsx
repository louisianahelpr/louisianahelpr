/**
 * L010 (landing audit 11-09): the landing's trust card told every signed-out visitor "Real accounts: every account
 * confirms its email", and the sections block "One account works in every section", because both read the member's
 * own identity_check answer, which is false signed out, while ID checks are on for everyone (prod, 11-09). The real
 * protection is the ID check. Both now read the switch for THIS viewer (useIdCheckOnForViewer): a guest reads whether
 * nothing: a guest is told the ID rule (identity_check is on for everyone; a guest cannot read the switch).
 *
 * Owner 2026-11-17: the money band's row of trust badges (ID-verified people / No cash changes hands / ...) is gone,
 * so the band makes no ID claim at all; the sections block still reads the switch.
 *
 * FTU-0742 (first-time user audit 12-03, High): the sections block's "Verify your ID once and it counts everywhere on
 * Helpr." sat under "Hire, work, buy and sell", an ID instruction on the most-visited page outside every allowed moment
 * (owner 2026-11-20: ID only at the offer, the hire and a delivery; never in Declutter or Shops). The landing makes no
 * ID claim at all now, in English or Spanish.
 *
 * @mutate src/components/landing/SectionsShowcase.tsx | {w("landing.sectionsHeading", "Hire, work, buy and sell. One account.")} | {w("landing.sectionsHeading", "Hire, work, buy and sell. One account.")} Verify your ID once and it counts everywhere on Helpr.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const state = vi.hoisted(() => ({ open: null as ReadonlySet<string> | null }));
vi.mock("@/components/landing/useSectionsOpen", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/components/landing/useSectionsOpen")>();
  return { ...real, useSectionsOpen: () => ({ open: state.open, settled: state.open !== null, failed: false }) };
});
vi.mock("@/lib/routePrefetch", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/routePrefetch")>();
  return { ...real, whenPageSettled: () => () => {} };
});
vi.mock("@/lib/socialAuth", () => ({ SOCIAL_SIGN_IN_ENABLED: false, signInWithProvider: vi.fn() }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: null, isReady: true }) }));

import { SectionsShowcase, TrustAndJoin } from "@/components/landing/SectionsShowcase";

afterEach(() => {
  cleanup();
  state.open = null;
});

describe("L010 + FTU-0742: the landing makes no ID claim to a guest", () => {
  it("the money band has no trust badges (owner 2026-11-17), so it makes no ID or email claim", () => {
    state.open = new Set(["identity_check", "declutter"]);
    render(<MemoryRouter><TrustAndJoin /></MemoryRouter>);
    expect(screen.queryByTestId("landing-trust-badges")).toBeNull();
    expect(screen.queryByText("ID-verified people")).toBeNull();
    expect(screen.queryByText("Every email confirmed")).toBeNull();
    expect(screen.queryByText("Real accounts")).toBeNull();
  });

  it("FTU-0742: the sections block tells nobody to verify an ID, even with the ID check on for everyone", () => {
    state.open = new Set(["identity_check", "declutter"]);
    const { container } = render(<MemoryRouter><SectionsShowcase /></MemoryRouter>);
    expect(screen.getByText("Hire, work, buy and sell. One account.")).toBeTruthy();
    expect(container.textContent ?? "").not.toMatch(/\bID\b|identidad/);
    expect(readFileSync(join(process.cwd(), "src/lib/i18n/enLanding.ts"), "utf8")).not.toContain("landing.idOnce");
    expect(readFileSync(join(process.cwd(), "src/lib/i18n/esLanding.ts"), "utf8")).not.toContain("landing.idOnce");
  });
});
