/**
 * Fix queue 1203, packet Q4-66 (Jobs: guest Browse, map and save). Mounts the real guest page and the real guest job
 * sheet and page, with every read answering a fixed list (never prod).
 *
 * @mutate src/pages/home/DashboardGuest.tsx | onJobAction={(id) => { const j = jobs.find((x) => x.id === id); if (j) openDetailJob(j); else navigate(`/jobs/${id}`); }} | onJobAction={requireSignup}
 * @mutate src/pages/home/DashboardGuest.tsx |   const view = appLook ? "list" : storedView; |   const view = storedView;
 * @mutate src/pages/home/DashboardGuest.tsx | <Suspense fallback={null}><MapShowListPill onClick={() => setView("list")} /></Suspense> | {null}
 * @mutate src/components/dashboard/GuestJobPreview.tsx |           <GuestSaveJobButton jobId={job.id} /> | {null}
 * @mutate src/components/dashboard/GuestJobPage.tsx |           <GuestSaveJobButton jobId={job.id} /> | {null}
 * @mutate src/components/dashboard/GuestSaveJobButton.tsx |         rememberPendingSave(jobId); | void 0;
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const h = vi.hoisted(() => ({
  jobs: [] as Record<string, unknown>[],
  desktop: true,
  writes: [] as Array<{ table: string; method: string; args: unknown[] }>,
  toasts: [] as string[],
}));

vi.mock("@/integrations/supabase/client", () => {
  const done = { data: [], count: 0, error: null };
  const chainFor = (table: string): Record<string, unknown> => {
    const chain: Record<string, unknown> = new Proxy({}, {
      get: (_t, k) => (k === "then"
        ? (r: (v: typeof done) => unknown) => Promise.resolve(done).then(r)
        : (...args: unknown[]) => { h.writes.push({ table, method: String(k), args }); return chain; }),
    });
    return chain;
  };
  return { supabase: { from: (t: string) => chainFor(t), rpc: () => chainFor("rpc"), auth: { getSession: async () => ({ data: { session: null }, error: null }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) }, channel: () => chainFor("channel"), removeChannel: () => {} } };
});
vi.mock("sonner", () => ({
  toast: Object.assign((m: string) => { h.toasts.push(m); }, { success: (m: string) => { h.toasts.push(m); }, error: () => {}, info: () => {}, warning: () => {}, dismiss: () => {} }),
  Toaster: () => null,
}));
vi.mock("@/pages/home/fetchGuestJobs", () => ({ fetchGuestJobs: async () => h.jobs, useBrowseShellHandoff: () => {} }));
vi.mock("@/pages/home/useGuestSessionCheck", () => ({ useGuestSessionCheck: () => true }));
vi.mock("@/pages/home/useGuestPosterEnrichment", () => ({ useGuestPosterEnrichment: (jobs: unknown[]) => ({ jobs, enrichmentSettled: true }) }));
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => h.desktop }));
// The map's pin card: tapping it calls the page's onJobAction with the job id, as PinPreview does.
vi.mock("@/components/BrowseMap", () => ({
  BrowseMap: ({ onJobAction }: { onJobAction?: (id: string) => void }) => (
    <div data-fake-map="">
      <button type="button" onClick={() => onJobAction?.("j1")}>pin j1</button>
    </div>
  ),
}));

import DashboardGuest from "@/pages/home/DashboardGuest";
import { GuestJobPreview } from "@/components/dashboard/GuestJobPreview";
import { GuestJobPage } from "@/components/dashboard/GuestJobPage";
import { usePendingSaveConsumer } from "@/hooks/usePendingSaveConsumer";
import { enPublic } from "@/lib/i18n/enPublic";
import { esPublic } from "@/lib/i18n/esPublic";

const job = (i: number) => ({
  id: `j${i}`, title: `SEED Job number ${i}`, description: "x", category: "cleaning", budget: 50 + i,
  urgent_fee: 0, location: "Lafayette, LA", parish: "Lafayette", status: "open", created_at: new Date(Date.now() - i * 60_000).toISOString(),
  date_needed: null, start_time: null, is_flexible_schedule: true, is_group_job: false, helpers_needed: 1, customer_id: `p${i}`,
  expires_at: null, boost_expires_at: null, pricing_mode: "fixed", photos: [],
});

let where = "";
function Probe() {
  const l = useLocation();
  where = `${l.pathname}${l.search}`;
  return null;
}
const settle = (ms = 400) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });

async function mountBrowse() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/browse"]}>
        <DashboardGuest />
        <Probe />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await settle();
}

beforeEach(() => {
  h.jobs = [job(1), job(2)];
  h.desktop = true;
  h.writes = [];
  h.toasts = [];
  where = "";
  window.sessionStorage.clear();
  window.localStorage.clear();
});

describe("Q4-66 guest Browse map", () => {
  it("JOB-020 FTU-0148: a pin's job opens the read-only preview, never the sign-up form", async () => {
    window.sessionStorage.setItem("helpr.browseView", "map");
    await mountBrowse();
    fireEvent.click(screen.getByRole("button", { name: "pin j1" }));
    await settle();
    expect(where.startsWith("/signup"), `went to ${where}`).toBe(false);
    const sheet = document.querySelector("[data-guest-job-preview]");
    expect(sheet, "no preview opened from the map").not.toBeNull();
    expect(sheet!.textContent).toContain("SEED Job number 1");
    expect(where).toContain("job=j1");
  });

  it("JOB-021: a Map remembered from a signed-in session never strands the app-look guest; it shows the list", async () => {
    h.desktop = false;
    window.sessionStorage.setItem("helpr.browseView", "map");
    await mountBrowse();
    expect(document.querySelector("[data-fake-map]"), "the app look drew the map").toBeNull();
    expect(screen.getAllByText(/SEED Job number/).length).toBe(2);
  });

  it("JOB-021: the desktop guest map has the members' List pill, and it goes back to the list", async () => {
    window.sessionStorage.setItem("helpr.browseView", "map");
    await mountBrowse();
    expect(document.querySelector("[data-fake-map]")).not.toBeNull();
    const pill = screen.getByTestId("browse-map-show-list");
    fireEvent.click(pill);
    await settle();
    expect(document.querySelector("[data-fake-map]")).toBeNull();
    expect(screen.getAllByText(/SEED Job number/).length).toBe(2);
  });
});

function SignedIn({ userId }: { userId: string }) {
  usePendingSaveConsumer(userId);
  return null;
}

describe("Q4-66 guest save", () => {
  const guestJob = { id: "j7", title: "SEED Wrap gifts", category: "errands", budget: 80, location: "Baton Rouge, LA" };

  for (const surface of ["GuestJobPreview", "GuestJobPage"] as const) {
    it(`JOB-012: ${surface} has a save button; it remembers the job, signs up with the job, and the session saves it ('Job saved')`, async () => {
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      const view = render(
        <QueryClientProvider client={qc}>
          <MemoryRouter initialEntries={["/browse"]}>
            {surface === "GuestJobPreview"
              ? <GuestJobPreview job={guestJob} onClose={() => {}} onSignUp={() => {}} />
              : <GuestJobPage job={guestJob} onSignUp={() => {}} onBrowse={() => {}} />}
            <Probe />
          </MemoryRouter>
        </QueryClientProvider>,
      );
      const save = screen.getByRole("button", { name: "Save this job. You'll sign up to keep it." });
      fireEvent.click(save);
      expect(where.startsWith("/signup"), `went to ${where}`).toBe(true);
      expect(decodeURIComponent(where)).toContain("/jobs/j7");
      view.unmount();

      // After sign-up: the first signed-in screen spends the pending save.
      render(
        <QueryClientProvider client={qc}>
          <SignedIn userId="u1" />
        </QueryClientProvider>,
      );
      await settle(50);
      const upsert = h.writes.find((w) => w.table === "saved_jobs" && w.method === "upsert");
      expect(upsert, "no saved_jobs write").toBeTruthy();
      expect(upsert!.args[0]).toEqual({ user_id: "u1", job_id: "j7" });
      expect(h.toasts).toContain("Job saved");
    });
  }

  it("JOB-012: the guest Browse card no longer takes the dead onToggleSave prop", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const src = readFileSync(resolve(__dirname, "../../pages/home/DashboardGuest.tsx"), "utf8");
    expect(src).not.toContain("onToggleSave=");
    // Floor: the guest card call is still there.
    expect(src).toContain('variant="guest"');
  });

  it("JOB-012: the save button's words are in English and Spanish, plain (no dash)", () => {
    const en = (enPublic as Record<string, string>)["pub.job.saveGuest"];
    const es = (esPublic as Record<string, string>)["pub.job.saveGuest"];
    expect(en).toBe("Save this job. You'll sign up to keep it.");
    expect(es).toBeTruthy();
    for (const s of [en, es]) expect(s).not.toMatch(/[—–]/);
  });
});
