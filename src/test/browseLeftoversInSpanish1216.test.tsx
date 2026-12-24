/**
 * JOB-029 / JOB-031 / JOB-019 / JOB-040 (audit 12-03): Browse's last English-only words. The member feed's load
 * error now uses the guest board's title (one outage, one wording), and the saved-only states, the own-jobs note,
 * the map overlays, the distance line and the saved-filter hint read the member's language.
 *
 * @mutate src/components/dashboard/JobFilters.tsx | wordInLang("jh.f.approxArea", "Measured from the middle of your parish. Allow location for an exact distance.") | "Measured from the middle of your parish. Allow location for an exact distance."
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";
import { es } from "@/lib/i18n/es";
import { enJobsHelpr } from "@/lib/i18n/enJobsHelpr";
import { esJobsHelpr } from "@/lib/i18n/esJobsHelpr";
import { SavedOnlyState } from "@/components/dashboard/SavedOnlyState";
import { NearbyContent } from "@/components/dashboard/JobFilters";
import { MapUnavailable } from "@/components/browseMap/MapOverlays";

vi.mock("@/lib/haptics", () => ({ hapticLight: () => {} }));

const src = (p: string) => readFileSync(resolve(__dirname, "../..", p), "utf8");

afterEach(() => { cleanup(); __resetLangForTests(); });

describe("Browse leftovers in Spanish", () => {
  beforeEach(async () => {
    __resetLangForTests();
    setLang("es");
    await ensureLangLoaded();
  });

  it("every new key has a Spanish twin that is not the English", () => {
    for (const k of ["jh.f.within", "jh.f.approxArea", "jh.f.howToSave", "jh.saved.nothingTitle", "jh.own.one", "jh.dismissed", "jh.map.unavailable", "jh.feed.offline"] as const) {
      expect(esJobsHelpr[k].length, k).toBeGreaterThan(15);
      expect(esJobsHelpr[k]).not.toBe(enJobsHelpr[k]);
    }
  });

  it("the saved-only empty state is Spanish", () => {
    render(<SavedOnlyState savedRead={{ failed: false, onRetry: () => {}, retrying: false, total: 0 }} />);
    expect(screen.getByText(esJobsHelpr["jh.saved.nothingTitle"])).toBeTruthy();
  });

  it("the map-unavailable note is Spanish", () => {
    render(<MapUnavailable />);
    expect(screen.getByText(esJobsHelpr["jh.map.unavailable"])).toBeTruthy();
  });

  it("the distance line says parish centre when the location is approximate (JOB-019)", () => {
    render(<NearbyContent locationFilter="nearby:10" setLocationFilter={() => {}} status="ready" approximate />);
    expect(screen.getByText(esJobsHelpr["jh.f.approxArea"])).toBeTruthy();
    cleanup();
    render(<NearbyContent locationFilter="nearby:10" setLocationFilter={() => {}} status="ready" />);
    expect(screen.getByText(esJobsHelpr["jh.f.within"].replace("{miles}", "10"))).toBeTruthy();
  });
});

describe("one outage, one title (JOB-031)", () => {
  it("the member feed's error uses the guest board's pub.jobsLoadFailed", () => {
    const feed = src("src/components/dashboard/BrowseTasksFeed.tsx");
    expect(feed).toContain('wordInLang("pub.jobsLoadFailed"');
    expect(feed).not.toContain("Can't load jobs right now.");
    expect(es["pub.jobsLoadFailed" as keyof typeof es]).toBeTruthy();
  });

  it("in English the approximate radius never claims 'of you'", () => {
    render(<MemoryRouter><NearbyContent locationFilter="nearby:5" setLocationFilter={() => {}} status="ready" approximate /></MemoryRouter>);
    expect(screen.queryByText(/of you\b/)).toBeNull();
  });
});

import { NearbyUnavailableLine } from "@/components/dashboard/NearbyUnavailableLine";
import { fireEvent } from "@testing-library/react";

describe("a picked radius with no location says so (JOB-019)", () => {
  it("draws one line with Try again, and none while loading or when the radius ran", () => {
    const retry = vi.fn();
    render(<NearbyUnavailableLine unavailable loading={false} onRetry={retry} />);
    expect(screen.getByText(/We can't see your location, so this list shows every distance\./)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(retry).toHaveBeenCalledTimes(1);
    cleanup();
    const { container } = render(<><NearbyUnavailableLine unavailable loading onRetry={retry} /><NearbyUnavailableLine unavailable={false} loading={false} onRetry={retry} /></>);
    expect(container.innerHTML).toBe("");
  });
});
