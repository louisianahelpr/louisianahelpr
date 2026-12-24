/**
 * FTU-0893 / FTU-0901: while a closed section's switch loads, its frame is the settled "Coming soon" header (no
 * search bone, no tabs bone, no "+ Add"), so the header never changes shape. A section already known open (the
 * member's switch read on, or open to everyone) keeps the open section's frame with its bones.
 * @mutate src/components/sections/SectionGateFrame.tsx | globalSearch={false} search={null} showAdd={false} | globalSearch={false} showAdd={false}
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const desktop = { on: false };
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => desktop.on }));
vi.mock("@/hooks/useAuthReady", async (orig) => ({ ...(await orig<object>()), useAuthReady: () => ({ user: { id: "u-1" }, isReady: true }) }));
vi.mock("@/components/sections/SectionScreen", () => ({
  SectionScreen: (p: { title: string; search?: unknown; tabs?: unknown; showAdd?: boolean; children: unknown }) => (
    <div data-frame="" data-title={p.title} data-search={p.search === null ? "none" : p.search === undefined ? "default" : "bone"} data-tabs={p.tabs ? "bone" : "none"} data-add={String(p.showAdd)} />
  ),
}));

import { SectionGateFrame, sectionKnownOpen } from "@/components/sections/SectionGateFrame";
import { featureSwitchBatchKey } from "@/lib/featureSwitchQuery";
import { SECTIONS_OPEN_QUERY_KEY } from "@/components/landing/useSectionsOpen";

afterEach(() => { cleanup(); desktop.on = false; });

function draw(section: "shops" | "homes", qc = new QueryClient()) {
  render(<QueryClientProvider client={qc}><MemoryRouter><SectionGateFrame section={section} label="Loading" /></MemoryRouter></QueryClientProvider>);
  return document.querySelector<HTMLElement>("[data-frame]")!.dataset;
}

describe("FTU-0893 / FTU-0901: a closed section's loading frame is its Coming soon header", () => {
  it.each(["shops", "homes"] as const)("%s, phone and desktop, switch unknown: no search bone, no tabs bone, no + Add", (section) => {
    for (const d of [false, true]) {
      desktop.on = d;
      const f = draw(section);
      expect(f.search, `${section} desktop=${d}`).toBe("none");
      expect(f.tabs).toBe("none");
      expect(f.add).toBe("false");
      cleanup();
    }
  });

  it("a member whose shops switch already read on keeps the open frame's bones", () => {
    const qc = new QueryClient();
    qc.setQueryData(featureSwitchBatchKey("u-1"), { shops: true });
    const f = draw("shops", qc);
    expect(f.search).toBe("bone");
    expect(f.tabs).toBe("bone");
  });

  it("open to everyone counts as known open", () => {
    const qc = new QueryClient();
    qc.setQueryData(SECTIONS_OPEN_QUERY_KEY, ["rentals"]);
    expect(sectionKnownOpen(qc, "rentals", null)).toBe(true);
    expect(sectionKnownOpen(qc, "shops", "u-1")).toBe(false);
  });
});
