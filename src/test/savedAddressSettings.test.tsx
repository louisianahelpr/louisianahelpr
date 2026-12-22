/**
 * V-324: a member adds, edits and removes a saved address in Settings, and Post a job offers it before the places of
 * earlier jobs. The server half (own rows only, four at most) is src/test/pglite/savedAddressesOwnRows.pglite.mjs.
 *
 * @mutate src/pages/post-job/useSavedJobAddress.ts | return [...own, ...fromJobs | return [...fromJobs
 * @mutate src/components/profile/SavedAddresses.tsx | if (row) void run(() => removeAddress(row.id), t("acct.addr.removed")); |
 * @mutate src/components/profile/SavedAddresses.tsx |     void run(() => saveAddress(user.id, id, { street, city, zip }), t("acct.addr.saved")); |
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("@/hooks/useMapKitJs", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useMapKitJs")>()),
  useMapKitJs: () => "missing-token" as const,
}));
vi.mock("@/components/postjob/CurrentLocationPill", () => ({ CurrentLocationPill: () => null }));
vi.mock("@/components/postjob/AppleMapPreview", () => ({ AppleMapPreview: () => null }));
vi.mock("@/components/postjob/CityAutocomplete", () => ({
  CityAutocomplete: (p: { value: string; onChange: (v: string) => void }) => (
    <input aria-label="City" value={p.value} onChange={(e) => p.onChange(e.target.value)} />
  ),
}));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" } }) }));
const api = vi.hoisted(() => ({ rows: [] as { id: string; street: string; city: string; zip: string }[], read: vi.fn(), save: vi.fn(), remove: vi.fn() }));
vi.mock("@/lib/savedAddresses", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/savedAddresses")>()),
  readSavedAddresses: api.read,
  saveAddress: api.save,
  removeAddress: api.remove,
}));
vi.mock("@/integrations/supabase/client", () => {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "not", "order"]) q[m] = () => q;
  q.limit = () => Promise.resolve({ data: [{ location: "9 Oak St, Lafayette, LA 70501" }], error: null });
  return { supabase: { from: () => q } };
});

import { SavedAddressRow } from "@/components/profile/SavedAddresses";
import { placesToOffer } from "@/pages/post-job/useSavedJobAddress";

const HOME = { id: "a1", street: "12 Bayou Rd", city: "Delcambre", zip: "70528" };
const job = (streetAddress: string) => ({ streetAddress, city: "Lafayette", addrState: "LA", zipCode: "70501" });

const open = async () => {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <SavedAddressRow />
    </QueryClientProvider>,
  );
  fireEvent.click(document.querySelector("[data-settings-row='saved-address']") as HTMLElement);
  await screen.findByRole("dialog");
};

beforeEach(() => {
  api.rows = [];
  api.read.mockReset().mockImplementation(async () => api.rows);
  api.save.mockReset().mockResolvedValue(undefined);
  api.remove.mockReset().mockResolvedValue(undefined);
});

describe("V-324: saved addresses in Settings", () => {
  it("Post a job offers the Settings address first, never the same place twice, four at most", () => {
    const places = placesToOffer([HOME], [{ streetAddress: "12 bayou rd", city: "Delcambre", addrState: "LA", zipCode: "70528-1234" }, job("1 A St"), job("2 A St"), job("3 A St"), job("4 A St")]);
    expect(places.map((p) => p.streetAddress)).toEqual(["12 Bayou Rd", "1 A St", "2 A St", "3 A St"]);
    expect(places.map((p) => !!p.fromSettings)).toEqual([true, false, false, false]);
    expect(placesToOffer([], [job("1 A St")])).toEqual([job("1 A St")]);
  });

  it("the row shows the member's own address before an earlier job's", async () => {
    api.rows = [HOME];
    await open();
    await waitFor(() => expect(document.querySelector("[data-settings-row='saved-address']")?.textContent).toContain("12 Bayou Rd"));
  });

  it("adds one, once the street, city and ZIP are whole", async () => {
    await open();
    fireEvent.click(await screen.findByRole("button", { name: "Add an address" }));
    const save = () => screen.getByRole("button", { name: "Save address" }) as HTMLButtonElement;
    expect(save().disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/street/i), { target: { value: "12 Bayou Rd" } });
    fireEvent.change(screen.getByLabelText("City"), { target: { value: "Delcambre" } });
    fireEvent.change(screen.getByLabelText(/zip/i), { target: { value: "705" } });
    expect(save().disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/zip/i), { target: { value: "70528" } });
    fireEvent.click(save());
    await waitFor(() => expect(api.save).toHaveBeenCalledWith("u1", null, { street: "12 Bayou Rd", city: "Delcambre", zip: "70528" }));
  });

  it("edits one", async () => {
    api.rows = [HOME];
    await open();
    fireEvent.click(await screen.findByRole("button", { name: "Edit 12 Bayou Rd" }));
    fireEvent.change(screen.getByLabelText(/street/i), { target: { value: "14 Bayou Rd" } });
    fireEvent.click(screen.getByRole("button", { name: "Save address" }));
    await waitFor(() => expect(api.save).toHaveBeenCalledWith("u1", "a1", { street: "14 Bayou Rd", city: "Delcambre", zip: "70528" }));
  });

  it("removes one only after asking", async () => {
    api.rows = [HOME];
    await open();
    fireEvent.click(await screen.findByRole("button", { name: "Remove 12 Bayou Rd" }));
    await screen.findByText("Remove this address?");
    expect(api.remove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(api.remove).toHaveBeenCalledWith("a1"));
  });

  it("offers no fifth", async () => {
    api.rows = [1, 2, 3, 4].map((n) => ({ ...HOME, id: `a${n}`, street: `${n} Bayou Rd` }));
    await open();
    await screen.findByRole("button", { name: "Edit 4 Bayou Rd" });
    expect(screen.queryByRole("button", { name: "Add an address" })).toBeNull();
  });
});
