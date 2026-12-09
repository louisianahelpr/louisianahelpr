/**
 * Fix queue 12-03, packet Q3-36 (review round 3), FTU-1658: an admin's "Restrict applications" reaches the Helpr
 * in every place it bites, with its end date.
 *   1. claim_series_dates inserts into applications, so a restricted Helpr picking series dates is refused with
 *      'applications_paused'. They read the same dated sentence as the apply toast, never the bare code.
 *   2. Warnings and strikes shows "Applications paused until <date CT>" (my_applications_paused_until(),
 *      20261209121000), in English and Spanish, and nothing when there is no restriction.
 *
 * @mutate src/lib/seriesDates.ts |   if (error?.message === "applications_paused") throw | if (false) throw
 * @mutate src/components/profile/WarningsTab.tsx |           <ApplicationsPausedRow userId={user?.id} />\n |
 * @mutate src/lib/applicationsPausedRead.ts |   const { data, error } = await supabase.rpc("my_applications_paused_until"); |   const { data, error } = await supabase.rpc("my_ban_review_is_open");
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "helpr-1" }, profile: null }) }));
vi.mock("@/lib/declutter/strikes", () => ({
  fetchMyActiveStrikeEnds: vi.fn(async () => []),
  fetchMyActiveStrikes: vi.fn(async () => 0),
  declutterReopensOn: () => null,
}));

import { claimSeriesDates } from "@/lib/seriesDates";
import { WarningsTab } from "@/components/profile/WarningsTab";

const END = "2030-03-04T21:00:00Z";
const pausedRefusal = { code: "P0001", message: "applications_paused", details: END, hint: null };

function rpcAnswers(answers: Record<string, { data: unknown; error: unknown }>) {
  rpc.mockImplementation(async (name: string) => answers[name] ?? { data: null, error: null });
}

function renderTab() {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <WarningsTab violations={[]} loading={false} onBack={() => {}} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => rpc.mockReset());
afterEach(() => cleanup());

describe("FTU-1658 a series claim refused by the applications restriction", () => {
  it("FTU-1658: says 'You can’t apply to jobs until … CT', not the bare code", async () => {
    rpcAnswers({ claim_series_dates: { data: null, error: pausedRefusal } });
    const err = await claimSeriesDates("job-1", ["2030-03-10"]).catch((e: Error) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toBe(
      "You can’t apply to jobs until Mon, Mar 4, 3:00 PM CT. Questions? Message our team from Help.",
    );
    expect((err as Error).message).not.toContain("applications_paused");
  });

  it("FTU-1658 control: a refusal with no date still gets a sentence", async () => {
    rpcAnswers({ claim_series_dates: { data: null, error: { ...pausedRefusal, details: "" } } });
    const err = await claimSeriesDates("job-1", ["2030-03-10"]).catch((e: Error) => e);
    expect((err as Error).message).toBe("You can’t apply to jobs for now. Questions? Message our team from Help.");
  });
});

describe("FTU-1658 Warnings and strikes names an active applications restriction", () => {
  it("FTU-1658: shows 'Applications paused until <date CT>' from my_applications_paused_until", async () => {
    rpcAnswers({ my_applications_paused_until: { data: END, error: null } });
    renderTab();
    expect(await screen.findByText("Applications paused until Mon, Mar 4, 3:00 PM CT")).toBeTruthy();
    expect(screen.getByText(/Our team paused your job applications\. It ends on its own at that time\./)).toBeTruthy();
    expect(rpc).toHaveBeenCalledWith("my_applications_paused_until");
  });

  it("FTU-1658 control: no restriction, no row", async () => {
    rpcAnswers({ my_applications_paused_until: { data: null, error: null } });
    renderTab();
    expect(await screen.findByText("No warnings or violations on record.")).toBeTruthy();
    await vi.waitFor(() => expect(rpc).toHaveBeenCalledWith("my_applications_paused_until"));
    expect(document.querySelector("[data-applications-paused]")).toBeNull();
  });

  it("FTU-1658 control: not deployed yet (PGRST202) shows nothing", async () => {
    rpcAnswers({ my_applications_paused_until: { data: null, error: { code: "PGRST202", message: "not found" } } });
    renderTab();
    await vi.waitFor(() => expect(rpc).toHaveBeenCalledWith("my_applications_paused_until"));
    expect(document.querySelector("[data-applications-paused]")).toBeNull();
  });

  it("FTU-1658: a Spanish reader gets it in Spanish", async () => {
    const { setLang, ensureLangLoaded, __resetLangForTests } = await import("@/lib/i18n/language");
    try {
      setLang("es");
      await ensureLangLoaded();
      rpcAnswers({ my_applications_paused_until: { data: END, error: null } });
      renderTab();
      expect(await screen.findByText(/^Solicitudes en pausa hasta el .+ CT$/)).toBeTruthy();
      expect(screen.getByText(/Nuestro equipo pausó sus solicitudes de trabajo\./)).toBeTruthy();
    } finally {
      __resetLangForTests();
    }
  });
});
