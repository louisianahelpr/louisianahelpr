/**
 * Fix queue 1203, Q4-18 third pass. DEC-177 (Deep audits 1203/Declutter/findings.json): the after-payment pieces
 * still in English or on the device's clock. Earlier packets moved most of the list into en/es keys; what was left:
 * the folded day-and-time picker's "Cancel" (the porch "Out until a time" row), and the seller-times deadline
 * (formatDeadline: "pick by Tue, Dec 8, 3:00 PM") read on the device's own zone while the slots beside it are Central.
 *
 * A TZ sweep file (forks pool) so the device zone really moves; each case checks the switch took effect.
 *
 * @mutate src/components/declutter/DeclutterFoldedTime.tsx | onClick={close}>{t("dho.foldedCancel")}</Button> | onClick={close}>Cancel</Button>
 * @mutate src/components/declutter/DeclutterPickupWindows.tsx |   return orderWhen(iso); |   return new Date(iso).toLocaleString(getLang() === "es" ? "es-US" : "en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
 */
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

const { FoldedTimePicker } = await import("@/components/declutter/DeclutterFoldedTime");
const { formatDeadline } = await import("@/components/declutter/DeclutterPickupWindows");
const { setLang, ensureLangLoaded } = await import("@/lib/i18n/language");
const { enDeclSell } = await import("@/lib/i18n/enDeclSell");
const { esDeclSell } = await import("@/lib/i18n/esDeclSell");

const ORIGINAL_TZ = process.env.TZ;
afterAll(() => {
  if (ORIGINAL_TZ === undefined) delete process.env.TZ;
  else process.env.TZ = ORIGINAL_TZ;
  setLang("en");
});
afterEach(cleanup);

function openPicker() {
  render(<FoldedTimePicker id="t" openLabel="Open it" title="Title" fieldLabel="Field" confirmLabel="Save" pending={false} onConfirm={() => {}} />);
  fireEvent.click(screen.getByRole("button", { name: "Open it" }));
}

describe("DEC-177: the after-payment pieces in the reader's language and on Louisiana's clock", () => {
  it("DEC-177: the folded time picker's cancel button is a key, in English and Spanish", async () => {
    expect(enDeclSell["dho.foldedCancel"]).toBe("Cancel");
    expect(esDeclSell["dho.foldedCancel"]).toBe("Cancelar");
    setLang("en");
    openPicker();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeTruthy();
    cleanup();
    setLang("es");
    await ensureLangLoaded();
    openPicker();
    expect(screen.getByRole("button", { name: "Cancelar" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
    setLang("en");
  });

  // 2026-12-08 21:00Z is 3:00 PM in Central; Tokyo reads it as 6:00 AM the next day.
  for (const tz of ["America/Chicago", "America/Los_Angeles", "UTC", "Asia/Tokyo"]) {
    it(`DEC-177: the seller-times deadline is Central on a device in ${tz}`, () => {
      process.env.TZ = tz;
      expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe(tz === "UTC" ? "UTC" : tz);
      setLang("en");
      expect(formatDeadline("2026-12-08T21:00:00Z")).toBe("Tue, Dec 8, 3:00 PM");
      setLang("es");
      expect(formatDeadline("2026-12-08T21:00:00Z")).toMatch(/^mar, 8 de dic, 3:00\sp\.\s?m\.$/);
      setLang("en");
    });
  }
});
