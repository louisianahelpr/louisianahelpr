/**
 * FTUD-217 (12-11): meetup spots and charities needed typed map coordinates, and Edit opened the form at the bottom of
 * the list, off-screen. Both cards now use the shared AddressAutocomplete (a pick fills the map point) and open Edit
 * right under its row.
 *
 * @mutate src/components/admin/settings/MeetupSpotsCard.tsx |               ...(a.point ? { lat: String(a.point.lat), lng: String(a.point.lng) } : {}), |
 * @mutate src/components/admin/settings/MeetupSpotsCard.tsx |               {editing?.id === r.id ? <SpotForm key={r.id} draft={editing} onDone={() => setEditing(null)} /> : null} |
 * @mutate src/components/admin/settings/DonationPartnersCard.tsx |               ...(a.point ? { lat: String(a.point.lat), lng: String(a.point.lng) } : {}), |
 * @mutate src/components/admin/settings/DonationPartnersCard.tsx |               {editing?.id === r.id ? <PartnerForm key={r.id} draft={editing} onDone={() => setEditing(null)} /> : null} |
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement } from "react";

vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }) }));
vi.mock("@/components/postjob/AddressAutocomplete", () => ({
  AddressAutocomplete: ({ id, value, onPick }: { id?: string; value: string; onPick: (a: { street: string; city: string; state: string; zipCode: string; point?: { lat: number; lng: number } }) => void }) => (
    <>
      <input id={id} readOnly value={value} />
      <button type="button" onClick={() => onPick({ street: "100 Main St", city: "Lafayette", state: "LA", zipCode: "70501", point: { lat: 30.22, lng: -92.02 } })}>Pick a place (probe)</button>
    </>
  ),
}));
const spot = { id: "s1", parish: "Lafayette", name: "LPD Safe Zone", address: "1 Police Dr", lat: 30.2, lng: -92, kind: "police", note: null, active: true };
const spot2 = { ...spot, id: "s2", name: "Busy Store" };
vi.mock("@/lib/declutter/meetup", () => ({ fetchAllMeetupSpots: async () => [spot, spot2], adminSaveMeetupSpot: vi.fn() }));
vi.mock("@/lib/declutter/donate", () => ({ fetchAllDonationPartners: async () => [{ ...spot, takes: null }, { ...spot2, takes: null }], adminSaveDonationPartner: vi.fn() }));

import { MeetupSpotsCard } from "./MeetupSpotsCard";
import { DonationPartnersCard } from "./DonationPartnersCard";

const wrap = (ui: ReactElement) => render(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>);
afterEach(() => cleanup());

describe("FTUD-217: admin places pick an address and edit in place", () => {
  for (const [name, card, formAttr] of [["Meetup spots", <MeetupSpotsCard key="m" />, "data-meetup-form"], ["Charities", <DonationPartnersCard key="d" />, "data-donation-partner-form"]] as const) {
    it(`${name}: Edit opens under its own row, and picking an address fills the map point`, async () => {
      wrap(card);
      const second = (await screen.findAllByText("Busy Store"))[0].closest("li") as HTMLElement;
      fireEvent.click(within(second).getByRole("button", { name: "Edit" }));
      const form = second.querySelector(`[${formAttr}="s2"]`) as HTMLElement;
      expect(form, "the form is inside the row that was edited").toBeTruthy();
      fireEvent.click(within(form).getByRole("button", { name: "Pick a place (probe)" }));
      expect((within(form).getByLabelText("Address") as HTMLInputElement).value).toBe("100 Main St, Lafayette, LA 70501");
      expect((within(form).getByLabelText("Latitude") as HTMLInputElement).value).toBe("30.22");
      expect((within(form).getByLabelText("Longitude") as HTMLInputElement).value).toBe("-92.02");
    });
  }
});
