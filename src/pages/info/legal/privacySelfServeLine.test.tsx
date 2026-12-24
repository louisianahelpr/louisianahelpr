/**
 * FTU-1546: the Privacy short version said you delete your account "from the Download your data card", but that card
 * only downloads (deletion is You › Settings › Delete account) and is hidden signed out (DataExportCard, owner 11-21).
 * The line now names the right place for each reader, in English and in the Spanish summary.
 * @mutate src/pages/info/legal/PrivacySection.tsx | and delete your account in You › Settings › Delete account. No waiting on support. | and delete your account there too. No waiting on support.
 */
import { afterEach, describe, it, expect, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const state = vi.hoisted(() => ({ signedIn: false }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: state.signedIn ? { id: "u1" } : null, isReady: true }) }));
vi.mock("@/components/landing/useSectionsOpen", () => ({ useSectionsOpen: () => ({ open: new Set(), settled: true, failed: false }) }));
vi.mock("@/lib/haptics", () => ({ hapticError: vi.fn(), hapticLight: vi.fn() }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: vi.fn() } }));

import { PrivacyContent } from "./PrivacySection";
import { PrivacySummaryEs } from "./PrivacySummaryEs";

function shortItems(): string[] {
  render(
    <MemoryRouter>
      <PrivacyContent />
    </MemoryRouter>,
  );
  const card = screen.getByText("The short version").closest("div.rounded-\\[20px\\]") as HTMLElement;
  return [...card.querySelectorAll("li")].map((li) => li.textContent ?? "");
}

describe("Privacy short version: download and delete point at the real places", () => {
  afterEach(() => {
    cleanup();
    state.signedIn = false;
  });

  it("signed in: card downloads, Settings deletes", () => {
    state.signedIn = true;
    const line = shortItems().find((t) => /No waiting on support/.test(t)) ?? "";
    expect(line).toContain("with Download your data below"); // V-616: the words are the link to the card
    expect(line).toContain("You › Settings › Delete account");
    expect(line).not.toMatch(/Delete your account or download your data yourself, anytime, from the Download your data card/);
  });

  it("signed out: no card to point at, so it says to log in", () => {
    const line = shortItems().find((t) => /No waiting on support/.test(t)) ?? "";
    expect(line).toMatch(/^Once you have an account, you can download your data or delete your account yourself, anytime, in You › Settings/); // V-616 wording, FTU-1546 places
    expect(line).not.toContain("card");
  });

  it("Spanish summary follows the same rule", () => {
    const { container, unmount } = render(<PrivacySummaryEs open idOn={false} signedIn={false} />);
    expect(container.textContent).toContain("Inicie sesión para descargar sus datos o eliminar su cuenta");
    unmount();
    const signed = render(<PrivacySummaryEs open idOn={false} signedIn />);
    expect(signed.container.textContent).toContain("elimine su cuenta en You › Settings › Delete account");
  });
});
