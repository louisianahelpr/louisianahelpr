/**
 * FTU-0355: a first Browse had no distance on any card, though the profile knew where the member is. The profile's
 * own point (stored coordinates, then ZIP, then parish) now feeds the cards and the sheet, with no device prompt.
 *
 * @mutate src/pages/home/viewerPoint.ts | getCachedUserLocation() ?? profileLoc; | getCachedUserLocation();
 */
import { describe, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { blankComments } from "@/test/helpers/blankNonCode";
import { getParishCentroid } from "@/lib/parishCentroids";

vi.mock("@/hooks/usePermissionRationale", () => ({ usePermissionRationale: () => ({ request: vi.fn() }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ profile: null }) }));

import { useProfileDerivedLocation } from "./useProfileDerivedLocation";
import { viewerPoint } from "@/pages/home/viewerPoint";

describe("FTU-0355: a profile-derived position for Browse distances", () => {
  it("stored coordinates (strings from PostgREST) are used as is", async () => {
    const { result } = renderHook(() => useProfileDerivedLocation({ latitude: "30.22", longitude: "-92.02", zip_code: null, parish: null }));
    await waitFor(() => expect(result.current).toEqual({ lat: 30.22, lng: -92.02, approximate: false }));
  });

  it("no coordinates: the parish centroid, marked approximate", async () => {
    const c = getParishCentroid("Lafayette")!;
    const { result } = renderHook(() => useProfileDerivedLocation({ latitude: null, longitude: null, zip_code: null, parish: "Lafayette" }));
    await waitFor(() => expect(result.current).toEqual({ lat: c.lat, lng: c.lng, approximate: true }));
  });

  it("no profile: nothing", () => {
    const { result } = renderHook(() => useProfileDerivedLocation(null));
    expect(result.current).toBeNull();
  });

  it("Browse and the job sheet fall back to it", () => {
    const read = (p: string) => blankComments(readFileSync(join(process.cwd(), p), "utf8"));
    // JFI-05: one answer for the list and the sheet (viewerPoint).
    expect(viewerPoint({ status: "idle" }, { lat: 30.2, lng: -92 })).toEqual({ lat: 30.2, lng: -92 });
    expect(read("src/components/dashboard/BrowseTasksFeed.tsx")).toContain("viewerPoint(filters.userLoc, filters.profileLoc)");
    expect(read("src/pages/home/DashboardDialogs.tsx")).toContain("viewerPoint(userLoc, profileLoc)");
    expect(read("src/hooks/useDashboardFilters.ts")).toContain("useProfileDerivedLocation(profile)");
    expect(read("src/pages/home/Dashboard.tsx")).toContain("profileLoc={filters.profileLoc}");
  });
});
