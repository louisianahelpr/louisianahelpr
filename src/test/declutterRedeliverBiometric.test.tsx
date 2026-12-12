/**
 * FTUD-216 (12-11): Admin > Declutter's "Send it to another Helpr" can strike the seller, so it asks first and then the
 * phone's Face ID (requireBiometric). A refused Face ID must send nothing: no adminRedeliverProblem call, no success
 * toast. biometricGatesAreProven.test.ts requires this refusal test for every gated component.
 *
 * @mutate src/components/admin/settings/DeclutterRedeliver.tsx |             if (!ok) return;\n | \n
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const h = vi.hoisted(() => ({ ok: false, redeliver: vi.fn(async () => undefined) }));
vi.mock("@/lib/biometricGate", () => ({ requireBiometric: vi.fn(async () => h.ok) }));
vi.mock("@/lib/declutter/handover", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/handover")>()),
  adminRedeliverProblem: h.redeliver,
}));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

import { toast } from "sonner";
import { requireBiometric } from "@/lib/biometricGate";
import { DeclutterRedeliver } from "@/components/admin/settings/DeclutterRedeliver";

function show() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(<QueryClientProvider client={qc}><DeclutterRedeliver problemId="p-1" fault="seller" strike note={null} busy={false} /></QueryClientProvider>);
  fireEvent.click(screen.getByRole("button", { name: "Send it to another Helpr" }));
  fireEvent.click(screen.getByRole("button", { name: "Yes, send it" }));
}

describe("FTUD-216: the redeliver decision waits on Face ID", () => {
  beforeEach(() => { h.redeliver.mockClear(); vi.mocked(toast).mockClear(); vi.mocked(requireBiometric).mockClear(); });

  it("Face ID refused: nothing is sent and nothing says it was decided", async () => {
    h.ok = false;
    show();
    await waitFor(() => expect(requireBiometric).toHaveBeenCalledTimes(1));
    await new Promise((r) => setTimeout(r, 20));
    expect(h.redeliver).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalled();
  });

  it("Face ID passed: the decision is sent once, with the seller's strike", async () => {
    h.ok = true;
    show();
    await waitFor(() => expect(h.redeliver).toHaveBeenCalledTimes(1));
    expect(h.redeliver.mock.calls[0]).toEqual(["p-1", "seller", true, null]);
  });
});
