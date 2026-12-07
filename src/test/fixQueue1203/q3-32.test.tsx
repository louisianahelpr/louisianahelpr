/**
 * Fix queue 1203, packet Q3-32 (Jobs: BrowseTasksFeed, DisputeDialog, CancellationDialog and neighbours).
 *
 * @mutate src/lib/cancelCardPartCopy.ts | return quote?.charge_state === "captured" && | return quote?.charge_state === "nope" &&
 * @mutate src/components/DisputeDialog.tsx | <DialogHero title="Open a dispute" /> | <DialogHero title="Something's not right" />
 * @mutate src/components/dashboard/BrowseTasksFeed.tsx | const fallbackLoc = filterLoc ?? getCachedUserLocation() ?? profileLoc; | const fallbackLoc = filterLoc ?? getCachedUserLocation();
 * @mutate src/pages/jobs/jobPage/jobFacts.tsx | return series ? `${series} · ${wordInLang("jh.pay.perVisit", "pay is per visit")}` : null; | return series;
 */
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { blankComments } from "@/test/helpers/blankNonCode";

let webDesktop = false;
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => webDesktop }));

import { cardPartNotRefundedNote } from "@/lib/cancelCardPartCopy";

const CARD_PART_NOT_REFUNDED = "A small part of a card payment can't be refunded.";
import { BrowseIntroStrip } from "@/components/dashboard/BrowseIntroStrip";
import { useProfileFallbackLocation } from "@/hooks/useProfileFallbackLocation";
import { seriesVisitsLine } from "@/pages/jobs/jobPage/jobFacts";
import { BrowseFiltersButton } from "@/components/dashboard/browseTasksToolbar/BrowseTasksActions";
import { MapToggleButton } from "@/components/dashboard/browseTasksToolbar/MapToggleButton";
import { enJobsHelpr } from "@/lib/i18n/enJobsHelpr";
import { esJobsHelpr } from "@/lib/i18n/esJobsHelpr";

const src = (p: string) => readFileSync(p, "utf8");
const code = (p: string) => blankComments(src(p));

beforeEach(() => {
  localStorage.clear();
  webDesktop = false;
});
afterEach(() => cleanup());

describe("Q3-32", () => {
  it("FTU-1702: the free-window line says a small part of a card payment can't be refunded, only when that is true", () => {
    expect(cardPartNotRefundedNote({ charge_state: "captured" }, 11622)).toBe(` ${CARD_PART_NOT_REFUNDED}`);
    // A hold is released whole, a gift/unquoted refund has no number: no sentence.
    expect(cardPartNotRefundedNote({ charge_state: "hold" }, 11622)).toBe("");
    expect(cardPartNotRefundedNote({ charge_state: "captured" }, null)).toBe("");
    expect(cardPartNotRefundedNote({ charge_state: "captured" }, 0)).toBe("");
    expect(cardPartNotRefundedNote(null, 11622)).toBe("");
    expect(code("src/components/CancellationDialog.tsx")).toContain(
      "No charge for your Helpr's time. {CANCEL_OVER_24H_NOT_A_STRIKE}{cardPartNotRefundedNote(quote, backToYouCents)}",
    );
    // No fee name and no figure (owner 2026-10-25).
    expect(CARD_PART_NOT_REFUNDED).not.toMatch(/fee|\$|%/i);
  });

  it("V-099 FTU-0349: Browse says what the page is for and how applying works, until hidden (per account)", () => {
    const { unmount } = render(<MemoryRouter><BrowseIntroStrip userId="u1" /></MemoryRouter>);
    expect(screen.getByText("Get paid for odd jobs near you, or hire a local hand for yours.")).toBeTruthy();
    expect(screen.getByText(/^Apply free\. If you're picked, you accept the offer, do the job, and get paid 3 days after the job is approved\.$/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "How it works" }).getAttribute("href")).toBe("/help");
    expect(screen.getByRole("button", { name: "Post a job" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Hide this" }));
    expect(document.querySelector("[data-browse-intro]")).toBeNull();
    expect(localStorage.getItem("lh.browseIntroHidden.u1")).toBe("1");
    unmount();
    const again = render(<MemoryRouter><BrowseIntroStrip userId="u1" /></MemoryRouter>);
    expect(document.querySelector("[data-browse-intro]")).toBeNull();
    again.unmount();
    render(<MemoryRouter><BrowseIntroStrip userId="u2" /></MemoryRouter>);
    expect(document.querySelector("[data-browse-intro]")).not.toBeNull();
    expect(code("src/components/dashboard/BrowseTasksFeed.tsx")).toContain("{!showFullSkeleton && <BrowseIntroStrip userId={user?.id} />}");
  });

  it("FTU-0350 FTU-1744: 'Application sent' says being picked is an offer to accept, then a confirm by 2 hours before", () => {
    const sent = code("src/components/dashboard/ApplicationSentDialog.tsx");
    expect(sent).toContain(
      "You get an offer to accept in Jobs, Working. You can message them, and you get the street address once you accept. Then confirm you'll be there by 2 hours before it starts. The first time, accepting also sets up where you get paid.",
    );
    // FTU-0350: the forewarning is about payouts only; the ID check is explained at accept (acceptPendingCopy).
    expect(sent).not.toMatch(/ID check|check your ID/);
  });

  it("FTU-0389: the formal dispute is 'Open a dispute'; 'Something's not right' stays on the fix path", () => {
    const d = code("src/components/DisputeDialog.tsx");
    expect(d).toContain('<DialogHero title="Open a dispute" />');
    expect(d).not.toContain("Something's not right");
    expect(d).toContain("Helpr support reads both sides and decides. The payment stays on hold until then.");
  });

  it("FTU-0391: the job dispute screens name one decider, Helpr support (DisputeTimelineDialog keeps Q5-156's \"our team\")", () => {
    const files = [
      "src/components/DisputeDialog.tsx",
      "src/components/guarantee/HelprGuaranteePanel.tsx",
      "src/components/jobs/MissedReturnSheet.tsx",
      "src/pages/posts/postedJobCard/posterDisputeControls.ts",
    ];
    for (const f of files) {
      const c = code(f);
      expect(c, f).not.toMatch(/[Aa]n admin\b/);
      expect(c, f).not.toMatch(/to Louisiana Helpr|until Louisiana Helpr|by our team|Helpr Support/);
    }
    expect(code("src/components/guarantee/HelprGuaranteePanel.tsx")).toContain('"Send to Helpr support"');
    expect(code("src/components/jobs/MissedReturnSheet.tsx")).toContain('"Send to Helpr support"');
  });

  it("FTU-0355: Browse falls back to the account's own location (no device prompt) so cards can show ~miles", async () => {
    const { result } = renderHook(() => useProfileFallbackLocation({ latitude: "30.4515", longitude: "-91.1871", zip_code: null, parish: null }));
    await waitFor(() => expect(result.current).toEqual({ lat: 30.4515, lng: -91.1871 }));
    const guest = renderHook(() => useProfileFallbackLocation(null));
    expect(guest.result.current).toBeNull();
    expect(code("src/components/dashboard/BrowseTasksFeed.tsx")).toContain("const profileLoc = useProfileFallbackLocation(profileLocation);");
    expect(code("src/pages/home/Dashboard.tsx")).toContain("profileLocation={profile}");
    expect(code("src/components/dashboard/BrowseTasksFeed.tsx")).toContain("const fallbackLoc = filterLoc ?? getCachedUserLocation() ?? profileLoc;");
  });

  it("FTU-0360: repeating and crew jobs say what the pay figure is per", () => {
    expect(seriesVisitsLine({ date_needed: "2037-12-07", recurrence_interval: "weekly", recurrence_days: [1], recurrence_weeks: 4 } as Parameters<typeof seriesVisitsLine>[0]))
      .toMatch(/ · pay is per visit$/);
    expect(seriesVisitsLine({ date_needed: "2037-12-07" } as Parameters<typeof seriesVisitsLine>[0])).toBeNull();
    expect(code("src/pages/jobs/jobPage/JobPage.tsx")).toContain('<FactRow label="Visits" data-job-series="">{seriesVisitsLine(job)}</FactRow>');
    expect(code("src/components/dashboard/JobDetailDialog.tsx")).toContain('wordInLang("jh.pay.perVisit", "pay is per visit")');
    expect(code("src/components/dashboard/jobDetailDialog/JobStatTiles.tsx")).toContain('sub: wordInLang("jh.pay.perPerson", "pay is per person"),');
  });

  it("V-100: at desktop web width Search, Filters and Map say what they are; phone keeps bare icons", () => {
    const filters = { activeFilterCount: 0, searchQuery: "", filtersOpen: false, searchOpen: false, setFiltersOpen: vi.fn(), setSearchOpen: vi.fn() } as unknown as Parameters<typeof BrowseFiltersButton>[0]["filters"];
    webDesktop = true;
    const desk = render(<><BrowseFiltersButton filters={filters} /><MapToggleButton visible={false} onToggle={vi.fn()} /></>);
    expect(desk.container.querySelector('[data-toolbar-word="filters"]')?.textContent).toBe("Filters");
    expect(desk.container.querySelector('[data-toolbar-word="map"]')?.textContent).toBe("Map");
    desk.unmount();
    webDesktop = false;
    const phone = render(<><BrowseFiltersButton filters={filters} /><MapToggleButton visible={false} onToggle={vi.fn()} /></>);
    expect(phone.container.querySelector("[data-toolbar-word]")).toBeNull();
    const actions = code("src/components/dashboard/browseTasksToolbar/BrowseTasksActions.tsx");
    expect(actions).toContain('wordInLang("jh.toolbar.search", "Search")');
    expect(actions).toContain('<SearchTriggerSlot width={worded ? SEARCH_WORDED_WIDTH : "40px"} />');
  });

  it("V-099 FTU-0349 FTU-0360 FTU-1702 V-100: every new string has Spanish, and none reads like AI copy", () => {
    const keys = Object.keys(enJobsHelpr).filter((k) => /^jh\.(cancel\.cardPartKept|browseIntro\.|pay\.per|toolbar\.)/.test(k));
    expect(keys.length).toBe(11);
    for (const k of keys) {
      const es = (esJobsHelpr as Record<string, string>)[k];
      expect(es, k).toBeTruthy();
      expect(es, k).not.toBe((enJobsHelpr as Record<string, string>)[k]);
      expect((enJobsHelpr as Record<string, string>)[k], k).not.toMatch(/—|seamless|effortless|elevate|unlock|empower|journey|!/i);
    }
  });
});
