/**
 * Fix queue 1203, packet Q4-59 (Jobs, day of the job: on the way, arrival, photos, working).
 *
 * @mutate src/components/PhotoProof.tsx | className="absolute -top-1.5 -right-1.5 w-8 h-8 rounded-full flex items-center justify-center active:scale-90 transition-all" | className="absolute top-1 right-1 w-5 h-5 rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 active:opacity-100 active:scale-90 transition-all"
 * @mutate src/components/PhotoProof.tsx |             {files.length > 0 && <PhotoProofNoRemoveNote />} |
 * @mutate src/components/statusUpdate.ts | await getLocation(newStatus === "on_the_way" ? "en_route" : "location"); | await getLocation();
 * @mutate src/components/trackingLocation.ts |     await requestPermission(kind, async () => { |     await requestPermission("location", async () => {
 * @mutate src/lib/runningLateDay.ts | now.toLocaleDateString("en-CA", { timeZone: "America/Chicago" }) | now.toLocaleDateString("en-CA")
 * @mutate src/pages/jobs/appliedJobCard/ConfirmedSection.tsx | isJobDayInLouisiana(job.date_needed) && !job.helper_arrived_at | !!job.date_needed && !job.helper_arrived_at
 * @mutate src/pages/jobs/jobPage/OnTheWayNow.tsx | {t(back ? "jl.nowOnWayBack" : "jl.nowOnWay", { name })} | {t("jl.nowOnWay", { name })}
 * @mutate src/pages/jobs/jobPage/JobPage.tsx | <OnTheWayNow job={dayJob} | <OnTheWayNow job={job}
 */
import type { ReactNode } from "react";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { blankComments } from "@/test/helpers/blankNonCode";

const mocks = vi.hoisted(() => ({ position: null as null | { status: string; latitude: number | null; longitude: number | null } }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn(), from: vi.fn() } }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/pages/jobs/jobPage/onTheWayPosition", () => ({ fetchOnTheWayPosition: vi.fn(async () => mocks.position) }));
vi.mock("@/components/TrackingMap", () => ({ TrackingMap: () => <div data-testid="map" /> }));

import { PermissionRationaleDialog } from "@/components/PermissionRationaleDialog";
import { explainPermission, __resolveRationale } from "@/hooks/usePermissionRationale";
import { enPermission } from "@/lib/i18n/enPermission";
import { esPermission } from "@/lib/i18n/esPermission";
import { trackingLocation } from "@/components/trackingLocation";
import { TRANSITION_TOAST } from "@/components/job-card/trackerTransitionCopy";
import { PhotoProofNoRemoveNote } from "@/components/PhotoProofNoRemoveNote";
import { enJobWorking } from "@/lib/i18n/enJobWorking";
import { esJobWorking } from "@/lib/i18n/esJobWorking";
import { isJobDayInLouisiana } from "@/lib/runningLateDay";
import { OnTheWayNow } from "@/pages/jobs/jobPage/OnTheWayNow";
import { jobOnContinueDay } from "@/lib/continueDay";
import { enJobLines } from "@/lib/i18n/enJobLines";
import { esJobLines } from "@/lib/i18n/esJobLines";
import type { JobPageRow } from "@/pages/jobs/jobPage/useJobPage";

const code = (rel: string) => blankComments(readFileSync(join(process.cwd(), rel), "utf8"));
const withClient = (ui: ReactNode) =>
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

afterEach(() => {
  act(() => __resolveRationale(false));
  cleanup();
  mocks.position = null;
});

describe("Q4-59: day of the job", () => {
  it("JOB-273 FTU-0541: the picked photo's X is always visible with a 32px tap target, and the dialog says uploads are final", () => {
    const src = code("src/components/PhotoProof.tsx");
    const btn = src.slice(src.indexOf("onClick={() => removeFile(i)}"), src.indexOf("<X className=", src.indexOf("onClick={() => removeFile(i)}")));
    expect(btn.length).toBeGreaterThan(40);
    expect(btn).toContain("w-8 h-8");
    expect(btn).not.toMatch(/opacity-0|group-hover:/);
    // The tile no longer clips the X that sits over its corner.
    expect(src).not.toContain('className="relative w-20 h-20 rounded-2xl overflow-hidden group"');
    expect(src).toContain("{files.length > 0 && <PhotoProofNoRemoveNote />}");
    render(<PhotoProofNoRemoveNote />);
    expect(screen.getByText("Photos can't be removed after you upload them.")).toBeTruthy();
    expect(enJobWorking["jw.proofNoRemove"]).toBe("Photos can't be removed after you upload them.");
    expect(esJobWorking["jw.proofNoRemove"]).toBeTruthy();
    expect(esJobWorking["jw.proofNoRemove"]).not.toBe(enJobWorking["jw.proofNoRemove"]);
  });

  it("JOB-261: On my way asks with its own sheet, which says the poster sees the Helpr on a map with the screen off", async () => {
    render(<PermissionRationaleDialog />);
    act(() => {
      void explainPermission("en_route", () => {});
    });
    await act(async () => {});
    const sheet = screen.getByRole("alertdialog");
    // W-LOCWORDS (walk 12-29): this is a browser, where nothing is shared with the screen off; the app's words say it is.
    // @mutate src/hooks/permissionRationaleCopy.ts | words?.webBody && !isNativePlatform ? | false ?
    expect(sheet.textContent).toContain("Keep Helpr open");
    expect(sheet.textContent).not.toContain("even with your screen off");
    expect(enPermission["perm.en_route.body"]).toContain("even with your screen off");
    expect(enPermission["perm.en_route.body"]).toContain("Sharing stops when you tap I've arrived.");
    // The next sheet, on I've arrived, never denies what this one said.
    for (const d of [enPermission["perm.location.body"], esPermission["perm.location.body"]]) expect(d).toMatch(/only checked while you're using the app, except on the way|Solo se revisa mientras usa la app, excepto de camino/);
    expect(sheet.textContent).not.toContain("only checked while you're using the app");
    for (const part of ["title", "body", "cta"] as const) {
      const key = `perm.en_route.${part}` as keyof typeof enPermission;
      expect(enPermission[key]).toBeTruthy();
      expect(esPermission[key]).toBeTruthy();
    }
    expect(esPermission["perm.en_route.body"]).toContain("pantalla apagada");
  });

  it("JOB-261: the On my way read goes through the en_route sheet; arrival keeps the location one", async () => {
    const requestPermission = vi.fn(async (_kind: string, run: () => Promise<void> | void) => {
      await run();
      return true;
    });
    const geo = { getCurrentPosition: (ok: (p: { coords: { latitude: number; longitude: number } }) => void) => ok({ coords: { latitude: 30.2, longitude: -92 } }) };
    Object.defineProperty(navigator, "geolocation", { value: geo, configurable: true });
    const { getLocation } = trackingLocation({ requestPermission, lastEnRouteFixRef: { current: null }, setJobStamps: vi.fn() });
    expect(await getLocation("en_route")).toEqual({ lat: 30.2, lng: -92 });
    expect(requestPermission.mock.calls[0][0]).toBe("en_route");
    await getLocation();
    expect(requestPermission.mock.calls[1][0]).toBe("location");
    expect(code("src/components/statusUpdate.ts")).toContain('await getLocation(newStatus === "on_the_way" ? "en_route" : "location");');
    // A Helpr whose phone already allowed location never sees the sheet: the toast says it too.
    expect(TRANSITION_TOAST.on_the_way).toContain("see you on a map until you tap I've arrived");
  });

  it("JOB-264: Running late shows on the job's Louisiana day, not the phone's date", () => {
    // 9 PM Dec 8 in Louisiana is already Dec 9 in UTC (and on a phone set to London).
    const lateEvening = new Date("2026-12-09T03:00:00Z");
    expect(isJobDayInLouisiana("2026-12-08", lateEvening)).toBe(true);
    expect(isJobDayInLouisiana("2026-12-09", lateEvening)).toBe(false);
    expect(isJobDayInLouisiana(null, lateEvening)).toBe(false);
    for (const f of ["src/pages/jobs/appliedJobCard/ConfirmedSection.tsx", "src/pages/jobs/jobPage/hiredPageMore.tsx"]) {
      const src = code(f);
      expect(src, f).toContain("isJobDayInLouisiana(job.date_needed) && !job.helper_arrived_at");
      expect(src, f).not.toContain("todayLocalISO()");
    }
  });

  it("JOB-268: on a set continue day the poster sees 'on the way back' with the live map, never day 1's arrival", async () => {
    const day1 = {
      id: "job-1", latitude: 30.2, longitude: -92.0, status: "in_progress",
      // A fixed day well over a year past (jobDayFixtureTimezone): day 1 is long gone, the continue day is the live one.
      helper_on_the_way_at: "2024-11-09T14:51:00Z", helper_arrived_at: "2024-11-09T15:04:00Z",
      helper_arrival_verified_at: null, poster_confirmed_arrival_at: null, helper_completed_at: null, poster_confirmed_working_at: null,
      date_needed: "2024-11-09", start_time: "09:00",
    } as unknown as JobPageRow;
    const row = { status: "set", new_date: "2024-11-12", new_start_time: "09:00:00" } as const;
    const dayJob = jobOnContinueDay(day1, row, "on_the_way");
    mocks.position = { status: "on_the_way", latitude: 30.21, longitude: -92.01 };
    withClient(<OnTheWayNow job={dayJob} helperFirst="Yusef" trackingStatus="on_the_way" back />);
    expect(await screen.findByText("Yusef is on the way back")).toBeTruthy();
    expect(await screen.findByTestId("map")).toBeTruthy();
    expect(screen.queryByText(/Yusef arrived/)).toBeNull();
    expect(screen.queryByText(/Nov 9/)).toBeNull();
    cleanup();
    // Day 1 (no continue day) reads as before.
    mocks.position = null;
    withClient(<OnTheWayNow job={{ ...day1, helper_arrived_at: null } as JobPageRow} helperFirst="Yusef" trackingStatus="on_the_way" />);
    expect(await screen.findByText(/Yusef is on the way/)).toBeTruthy();
    expect(screen.queryByText("Yusef is on the way back")).toBeNull();
    const page = code("src/pages/jobs/jobPage/JobPage.tsx");
    expect(page).toContain('(!continueDay.row || continueDay.row.status === "set") && !noShowLead && <OnTheWayNow job={dayJob}');
    expect(page).toContain("showsNow(dayJob, trackingStatus)");
    expect(enJobLines["jl.nowOnWayBack"]).toBe("{name} is on the way back");
    expect(esJobLines["jl.nowOnWayBack"]).toBeTruthy();
    expect(esJobLines["jl.nowArrivedBack"]).toBeTruthy();
  });
});
