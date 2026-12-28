/**
 * GRO-06 (audit 12-27): we did not know where 25 of the 29 newest members live, because the town was asked eighth of nine
 * and the tap opened the top of the profile page. The ZIP is asked first after the tour, in Get started itself. Review
 * 12-28: the ZIP's town is filled too (a member with only a ZIP was missing from every search by town), and neither one
 * is ever written over.
 *
 * @mutate src/pages/home/homeDashboard/GetStartedGuide.tsx |     town: () => setZipOpen((o) => !o && !zipSaved), |     town: () => navigate("/profile?tab=profile"),
 * @mutate src/pages/home/homeDashboard/GuideZipForm.tsx |     if (place.status !== "resolved") { |     if (false) {
 * @mutate src/pages/home/homeDashboard/GuideZipForm.tsx | ? null : "zip_not_saved"; | ? null : null;
 * @mutate src/pages/home/homeDashboard/GuideZipForm.tsx | .or("zip_code.is.null,zip_code.eq.") |
 * @mutate src/pages/home/homeDashboard/GuideZipForm.tsx | .or("location.is.null,location.eq."); | ;
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { GuideZipForm } from "@/pages/home/homeDashboard/GuideZipForm";
import { guideSteps } from "@/pages/home/homeDashboard/GetStartedGuide";
import { blankComments } from "./helpers/blankNonCode";
import { readFileSync } from "node:fs";

/** One member's row, answered the way the database would: a filtered update writes only while that column is empty. */
const h = vi.hoisted(() => ({
  parish: vi.fn(), city: vi.fn(), refuse: false,
  row: { zip_code: null, location: null, parish: null } as Record<string, string | null>,
}));
vi.mock("@/lib/parishLookup", () => ({ resolveParishByZip: (z: string) => h.parish(z), resolveCityByZip: (z: string) => h.city(z) }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => {
  const write = (values: Record<string, string>) => {
    let only: string | null = null;
    const run = () => {
      if (h.refuse || (only && (h.row[only] ?? "") !== "")) return { data: [], error: null };
      Object.assign(h.row, values);
      return { data: [{ user_id: "u1" }], error: null };
    };
    const q = {
      eq: () => q,
      or: (f: string) => { only = f.split(".")[0]; return q; },
      select: async () => run(),
      then: (ok: (v: unknown) => unknown) => Promise.resolve(run()).then(ok),
    };
    return q;
  };
  return { supabase: { from: () => ({ update: write, select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { zip_code: h.row.zip_code }, error: null }) }) }) }) } };
});

const saved = vi.fn();
const show = () => render(<QueryClientProvider client={new QueryClient()}><GuideZipForm userId="u1" onSaved={saved} /></QueryClientProvider>);
const save = (zip: string) => {
  fireEvent.change(screen.getByLabelText("Your ZIP code"), { target: { value: zip } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
};

beforeEach(() => {
  h.parish.mockReset().mockResolvedValue({ status: "resolved", parish: "Iberia" });
  h.city.mockReset().mockResolvedValue("New Iberia");
  h.refuse = false;
  h.row = { zip_code: null, location: null, parish: null };
  saved.mockReset();
});
afterEach(cleanup);

describe("GRO-06: Get started asks for the ZIP early, and in place", () => {
  it("comes first, or right after the tour", () => {
    expect(guideSteps([], true, false, true, { tour: true, shop: true, fewJobs: true, emails: true }).slice(0, 2)).toEqual(["tour", "town"]);
    expect(guideSteps(["sell"], true, false, true)[0]).toBe("town");
    expect(guideSteps([], true, false, false)).not.toContain("town");
    const guide = blankComments(readFileSync("src/pages/home/homeDashboard/GetStartedGuide.tsx", "utf8"));
    expect(guide).toMatch(/s\.key === "town" && zipOpen && !s\.done && <GuideZipForm /);
    expect(guide).toContain("town: () => setZipOpen(");
  });

  it("saves the ZIP with its parish and town, and says who sees what", async () => {
    show();
    expect(screen.getByText("Other members see your town and parish, never your ZIP.")).toBeTruthy();
    save("70560-1234");
    await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
    expect(h.row).toEqual({ zip_code: "70560", parish: "Iberia", location: "New Iberia" });
  });

  it("never writes over a ZIP or a town saved meanwhile", async () => {
    h.row = { zip_code: "70501", location: null, parish: "Lafayette" };
    show();
    save("70560");
    await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
    expect(h.row).toEqual({ zip_code: "70501", location: null, parish: "Lafayette" });
    cleanup();
    h.row = { zip_code: "", location: "Loreauville", parish: null };
    show();
    save("70560");
    await waitFor(() => expect(saved).toHaveBeenCalledTimes(2));
    expect(h.row).toEqual({ zip_code: "70560", location: "Loreauville", parish: "Iberia" });
  });

  it("a ZIP that is not in Louisiana saves nothing and says so; a refused write is not called saved", async () => {
    h.parish.mockResolvedValue({ status: "unknown-zip", zip: "77001" });
    show();
    save("77001");
    expect(await screen.findByText(/We don't know that ZIP in Louisiana/)).toBeTruthy();
    h.parish.mockResolvedValue({ status: "resolved", parish: "Iberia" });
    h.refuse = true;
    save("70560");
    expect(await screen.findByText("That didn't save. Try again.")).toBeTruthy();
    expect(saved).not.toHaveBeenCalled();
    expect(h.row.zip_code).toBeNull();
  });
});
