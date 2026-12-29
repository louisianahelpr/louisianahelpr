/**
 * The matchmaker link's price, typed one key at a time (2026-12-29). The box dropped the point at each key, so "12.50" became
 * 1250 and the link opened Post a job at $1,250 (over the cap, so with no price at all). Same rule as every other
 * whole-dollar box (src/lib/moneyInput.ts, moneyBoxesKeyByKey.test.tsx).
 *
 * @mutate src/components/admin/AdminGrowthLinks.tsx | setPrice(wholeDollarsBox(e.target.value, 4)) | setPrice(e.target.value.replace(/\D/g, ""))
 */
import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { trackedFiles } from "@/test/helpers/trackedFiles";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: async () => ({ data: [], error: null }) } }));
vi.mock("@/components/ui/select", () => ({
  Select: ({ onValueChange }: { onValueChange: (v: string) => void }) => <button type="button" onClick={() => onValueChange("yard_work")}>pick</button>,
  SelectContent: () => null, SelectItem: () => null, SelectTrigger: () => null, SelectValue: () => null,
}));
import AdminGrowthLinks from "./AdminGrowthLinks";

it.each([["12.50", "12"], ["12,50", "12"], ["80", "80"], ["1,000", "1000"]])("%s makes a link for $%s", (keys, dollars) => {
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AdminGrowthLinks /></QueryClientProvider>);
  fireEvent.click(screen.getByRole("button", { name: "pick" }));
  const box = screen.getByLabelText("Price ($)") as HTMLInputElement;
  for (const k of keys) fireEvent.change(box, { target: { value: box.value + k } });
  expect(new URL(screen.getByTestId("mm-link").textContent!).searchParams.get("price")).toBe(dollars);
  fireEvent.blur(box);
  expect(box.value).toBe(dollars);
});

/** The class: a dollar box that keeps digits only joins the cents onto the dollars. */
it("no price, budget or amount box anywhere strips the point as it is typed", () => {
  const files = trackedFiles("src").filter((f) => f.endsWith(".tsx") && !f.includes(".test."));
  expect(files.length).toBeGreaterThan(500);
  const STRIPS = /set(\w*(?:Price|Budget|Amount|Dollars|Rate|Cost|Fee|Rent|Deposit|Offer)\w*)\(\s*e\.target\.value\.replace\(\/(?:\\D|\[\^0-9\]|\[\^\\d\])\/g/;
  expect("setPrice(e.target.value.replace(/\\D/g, \"\"))").toMatch(STRIPS);
  expect(files.filter((f) => STRIPS.test(readFileSync(f, "utf8")))).toEqual([]);
});
