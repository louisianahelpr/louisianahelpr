/**
 * OWN-10 (owner 2026-12-11 "Everything for declutter should be on for everyone", relayed by the lead): a Declutter
 * buyer may have a small item shipped to any of the 50 states or DC; the seller still ships from Louisiana. Spec
 * decision 3 ("Louisiana addresses only") was enforced in four layers, and each one must agree or a buyer outside
 * Louisiana is refused somewhere along the way:
 *   1. the client picker (ShipToMe: it sent state "LA" for every buyer and refused any non-Louisiana ZIP);
 *   2. ship-rates (easypostRates.ts shipToFromBody);
 *   3. the shipping_quotes ship_to CHECK, 4. the shipments ship_to CHECK (newest migration that defines each).
 * This test keeps the state set identical in all of them, and renders the picker with a Texas address.
 *
 * @mutate src/lib/shipping/policy.ts |   "SC", "SD", "TN", "TX", "UT", "VT", "VA", "WA", "WV", "WI", "WY", |   "SC", "SD", "TN", "UT", "VT", "VA", "WA", "WV", "WI", "WY",
 * @mutate supabase/functions/_shared/easypostRates.ts |   "SC", "SD", "TN", "TX", "UT", "VT", "VA", "WA", "WV", "WI", "WY", |   "SC", "SD", "TN", "UT", "VT", "VA", "WA", "WV", "WI", "WY",
 * @mutate supabase/migrations/20261211210741_declutter_ship_to_any_us_state.sql | ALTER TABLE public.shipping_quotes ADD CONSTRAINT shipping_quotes_ship_to_check CHECK ( | ALTER TABLE public.shipping_quotes ADD CONSTRAINT shipping_quotes_ship_to_check CHECK ( ship_to ->> 'state' = 'LA' AND
 * @mutate src/components/declutter/ShipToMe.tsx | state: usState, zip: zip.trim() }), | state: "LA", zip: zip.trim() }),
 * @mutate src/lib/shipping/policy.ts |     && typeof zip === "string" && /^[0-9]{5}(-[0-9]{4})?$/.test(zip.trim()) | && typeof zip === "string" && /^(70[013-8]\|71[0-4])[0-9]{2}$/.test(zip.trim())
 * PGlite proof of the two CHECKs (3x replay): src/test/pglite/shipToAnyUsState.pglite.mjs.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { blankSqlComments } from "@/test/helpers/blankNonCode";
import { US_SHIP_STATES as CLIENT_STATES, isUsShipTo } from "@/lib/shipping/policy";
import { US_SHIP_STATES as SERVER_STATES, shipToFromBody } from "../../supabase/functions/_shared/easypostRates";

const fetchShipRates = vi.fn(async () => [
  { quote_id: "11111111-1111-4111-8111-111111111111", service: "usps_ground_advantage", rate_cents: 912, delivery_days: 4, preselected: true },
]);
vi.mock("@/lib/declutter/api", () => ({ fetchShipRates: (...a: unknown[]) => fetchShipRates(...(a as [])) }));
import { ShipToMe } from "@/components/declutter/ShipToMe";

const MIG_DIR = join(process.cwd(), "supabase/migrations");

/** The state list inside the NEWEST migration that (re)adds a constraint, comments blanked. */
function newestCheckStates(constraint: string): { file: string; states: string[] } {
  const files = readdirSync(MIG_DIR).filter((f) => f.endsWith(".sql")).sort().reverse();
  for (const file of files) {
    const sql = blankSqlComments(readFileSync(join(MIG_DIR, file), "utf8"));
    const at = sql.indexOf(`ADD CONSTRAINT ${constraint}`);
    if (at < 0) continue;
    const end = sql.indexOf(";", at);
    const body = sql.slice(at, end);
    return { file, states: [...body.matchAll(/'([A-Z]{2})'/g)].map((m) => m[1]) };
  }
  throw new Error(`no migration adds ${constraint}`);
}

const sorted = (s: Iterable<string>) => [...new Set(s)].sort();

describe("OWN-10: Declutter ships to any US address (50 states + DC), the same set in every layer", () => {
  it("client, ship-rates and both CHECKs hold the same 51 codes", () => {
    expect(CLIENT_STATES.size).toBe(51);
    expect(sorted(CLIENT_STATES)).toEqual(sorted(SERVER_STATES));
    for (const c of ["shipping_quotes_ship_to_check", "shipments_ship_to_check"]) {
      const { file, states } = newestCheckStates(c);
      expect(file, c).toBe("20261211210741_declutter_ship_to_any_us_state.sql");
      expect(sorted(states), c).toEqual(sorted(CLIENT_STATES));
    }
  });

  it("the rule itself: any state in the set with a 5-digit ZIP; territories and military mail are not offered", () => {
    expect(isUsShipTo("TX", "75001")).toBe(true);
    expect(isUsShipTo("la", "70112-1234")).toBe(true);
    expect(isUsShipTo("PR", "00901")).toBe(false);
    expect(isUsShipTo("AE", "09001")).toBe(false);
    expect(isUsShipTo("TX", "7500")).toBe(false);
    let agree = 0;
    for (const s of [...CLIENT_STATES, "PR", "GU", "AA", "XX"]) {
      const server = shipToFromBody({ street1: "1 Main St", city: "X", state: s, zip: "75001" }).ok;
      if (server === isUsShipTo(s, "75001")) agree++;
    }
    expect(agree).toBe(CLIENT_STATES.size + 4);
  });

  it("the picker sends the state the buyer picked (a Texas buyer gets Texas prices, never a forced LA)", async () => {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ShipToMe sellerId="s2" picked={null} onPick={() => {}} />
      </QueryClientProvider>,
    );
    expect((screen.getByLabelText("State") as HTMLSelectElement).value).toBe("LA");
    fireEvent.change(screen.getByLabelText("Street address"), { target: { value: "1 Main St" } });
    fireEvent.change(screen.getByLabelText("City"), { target: { value: "Dallas" } });
    fireEvent.change(screen.getByLabelText("State"), { target: { value: "TX" } });
    fireEvent.change(screen.getByLabelText("ZIP"), { target: { value: "75001" } });
    expect(screen.queryByText("Enter a 5-digit ZIP.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Get prices" }));
    await waitFor(() => expect(fetchShipRates).toHaveBeenCalledWith("s2", { street1: "1 Main St", city: "Dallas", state: "TX", zip: "75001" }));
  });
});
