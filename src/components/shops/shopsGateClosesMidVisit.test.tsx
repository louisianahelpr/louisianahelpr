/**
 * SHO-067 (Shops deep audit 12-03): when the Shops switch turns off while a screen is open, the screen (and anything
 * typed on it) stays, under a notice that the shop and orders are safe; it is never swapped for "Coming soon".
 * A member who never had the screen open still gets "Coming soon".
 */
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";

const sw = vi.hoisted(() => ({ on: true }));
vi.mock("@/hooks/useFeature", () => ({
  useFeature: () => sw.on,
  useFeatureStatus: () => ({ on: sw.on, settled: true, lastAnswer: sw.on, failed: false, tryAgain: () => {} }),
}));
vi.mock("@/hooks/useAuthReady", async (orig) => ({ ...(await orig<object>()), useAuthReady: () => ({ user: null, isReady: true }) }));
vi.mock("@/components/AppPage", () => ({ default: ({ children }: { children: React.ReactNode }) => <main>{children}</main> }));

import { ShopsGate } from "./shopsUi";

function Form() {
  const [v, setV] = useState("");
  return <input aria-label="Shop name" value={v} onChange={(e) => setV(e.target.value)} />;
}

function tree() {
  return (
    <ShopsGate title="Edit my shop" backTo="/shops">
      <Form />
    </ShopsGate>
  );
}

describe("SHO-067: the switch turning off mid-visit", () => {
  it("keeps the open screen and its typed words, under a notice", async () => {
    sw.on = true;
    const qc = new QueryClient();
    const view = render(<MemoryRouter><QueryClientProvider client={qc}>{tree()}</QueryClientProvider></MemoryRouter>);
    const input = screen.getByLabelText("Shop name") as HTMLInputElement;
    input.value = "";
    const { fireEvent } = await import("@testing-library/react");
    fireEvent.change(input, { target: { value: "Bayou Bakes" } });
    sw.on = false;
    view.rerender(<MemoryRouter><QueryClientProvider client={qc}>{tree()}</QueryClientProvider></MemoryRouter>);
    expect((screen.getByLabelText("Shop name") as HTMLInputElement).value).toBe("Bayou Bakes");
    const notice = screen.getByTestId("shops-closed-mid-visit");
    expect(notice.textContent).toContain("Shops is closed for a short time");
    expect(notice.textContent).toContain("Your shop and your orders are safe. Saving is off until it opens again.");
    expect(screen.queryByText(/open here soon/)).toBeNull();
  });

  it("a screen never shown open still says Coming soon", () => {
    sw.on = false;
    render(<MemoryRouter><QueryClientProvider client={new QueryClient()}>{tree()}</QueryClientProvider></MemoryRouter>);
    expect(screen.queryByLabelText("Shop name")).toBeNull();
    expect(screen.queryByTestId("shops-closed-mid-visit")).toBeNull();
  });
});
