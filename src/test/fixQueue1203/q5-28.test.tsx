/**
 * Fix queue 1203 Q5-28: DEC-342 + FTU-1249 (settings row words), FTU-1244 (one name per way to sell), DEC-193 (no dead
 * porch-day button), DEC-188 (picker stays open until the move is answered). FTU-1215 and DEC-344 were fixed earlier.
 *
 * @mutate src/components/declutter/DeclutterFoldedTime.tsx | await onConfirm(at); | onConfirm(at);
 * @mutate src/components/declutter/DeclutterPorchDay.tsx | {otherDays.length > 0 && <Button | {<Button
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/components/DateTimeField", () => ({
  DateTimeField: ({ value, onChange }: { value: string; onChange: (v: string) => void }) => (
    <input aria-label="when" value={value} onChange={(e) => onChange(e.target.value)} />
  ),
}));
vi.mock("@/lib/declutter/handover", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/handover")>()),
  fetchPorchDays: vi.fn(async () => []),
  fetchMyHandover: vi.fn(async () => null),
}));

const { FoldedTimePicker } = await import("@/components/declutter/DeclutterFoldedTime");
const { PorchDayPanel } = await import("@/components/declutter/DeclutterPorchDay");
const { enListingParts } = await import("@/lib/i18n/enListingParts");
const { esListingParts } = await import("@/lib/i18n/esListingParts");
const { enDeclutter } = await import("@/lib/i18n/enDeclutter");
const { enSellForm } = await import("@/lib/i18n/enSellForm");
const { enDeclSell } = await import("@/lib/i18n/enDeclSell");
const { esDeclSell } = await import("@/lib/i18n/esDeclSell");

afterEach(cleanup);

describe("Q5-28 copy", () => {
  it("DEC-342 + FTU-1249: the settings rows say what they mean, in English and Spanish", () => {
    expect(enListingParts["lp.sr.free"]).toBe("If it doesn't sell");
    expect(enListingParts["lp.sr.never"]).toBe("Never goes free");
    expect(enListingParts["lp.sr.after"]).toBe("Free after {n} days");
    expect(enListingParts["lp.sr.dropsFloor"]).toBe("Lowers {pct}% each evening until it sells, never below {floor}");
    expect(esListingParts["lp.sr.free"]).toBe("Si no se vende");
    expect(esListingParts["lp.sr.dropsFloor"]).toContain("{pct}");
    expect(esListingParts["lp.sr.dropsFloor"]).toContain("{floor}");
  });
  // FTUD-230: the bunch is "Sell a bunch" everywhere (the chooser card's name), the move is "Moving sale".
  it("FTU-1244: one name for each way to sell", () => {
    expect(enListingParts["lp.bv.title"]).toBe("Sell a bunch");
    expect(enListingParts["lp.mv.head"]).toBe("Moving sale");
    expect(esListingParts["lp.mv.head"]).toBe("Venta por mudanza");
    expect(enListingParts["lp.bv.moveTitle"]).toBe("Moving sale");
    expect(enDeclutter["decl.hv.ways"]).toBe("Sell a bunch, give away free, or get help selling");
    expect(enDeclutter["decl.hv.otherWays"]).toBe("Sell a bunch, give away, or a moving sale?");
    expect(enSellForm["sf.continueBunch"]).toBe("Continue your items from last time");
    expect(enDeclutter["decl.hv.waysMoving"]).toBe("Sell a bunch, a moving sale, give away free, or get help selling");
    expect(enDeclSell["dsc.kept.bunch"]).toBe("Sell a bunch");
    expect(enDeclSell["dsc.kept.move"]).toBe("Moving sale");
    expect(enDeclSell["dsc.kept.bunchLine"]).toBe("Your items from last time.");
    expect(enDeclSell["dsc.kept.moveLine"]).toBe("Your moving sale.");
    expect(esDeclSell["dsc.kept.bunch"]).toBe("Vender varios");
  });
});

describe("DEC-193: porch-day panel with no days left", () => {
  it("DEC-193: draws no Book / Move button when there are no days to pick", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={qc}><PorchDayPanel orderId="o1" side="buyer" booking={null} fallback={null} /></QueryClientProvider>);
    await screen.findByText(/no pickup days|isn't any|none/i).catch(() => null);
    await waitFor(() => expect(document.querySelector("fieldset")).toBeTruthy());
    expect(document.querySelector("fieldset button")).toBeNull();
  });
});

describe("DEC-188: the picker waits for the answer", () => {
  it("DEC-188: a refused move keeps the picker open with the chosen time; a success folds it", async () => {
    const onConfirm = vi.fn().mockRejectedValueOnce(new Error("invalid_slot")).mockResolvedValueOnce(undefined);
    render(<FoldedTimePicker id="t" openLabel="Open" title="T" fieldLabel="F" confirmLabel="Save" pending={false} onConfirm={onConfirm} />);
    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    fireEvent.change(screen.getByLabelText("when"), { target: { value: "2026-12-20T10:00" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(onConfirm).toHaveBeenCalledTimes(1));
    await waitFor(() => expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(false));
    expect((screen.getByLabelText("when") as HTMLInputElement).value).toBe("2026-12-20T10:00");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Open" })).toBeTruthy());
  });
});
