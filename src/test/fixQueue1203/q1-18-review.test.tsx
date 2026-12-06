/**
 * Fix queue 12-03, packet Q1-18, review follow-up for DEC-196. The server already takes "Picked up" with no location once
 * the seller handed the item over to this Helpr (helpr_task_picked_up in 20261206151858 logs "no location"), but the app
 * read the location first and stopped on location_required, so a Helpr with location off still couldn't tap Picked up.
 * Now a route stop the seller handed over sends Picked up with null lat and lng when the location is refused; any other
 * pickup still stops on the refusal and sends nothing.
 *
 * @mutate src/components/declutter/useTaskSteps.ts |         if (handedOver) return null; |         if (false) return null;
 * @mutate src/components/declutter/StopActions.tsx |   const handedOver = !!stop.handed_over_at \|\| !!view.data?.handed_over_at; |   const handedOver = false;
 * @mutate src/lib/helprTasks/api.ts | p_lat: where?.lat ?? null, p_lng: where?.lng ?? null | p_lat: where?.lat ?? 0, p_lng: where?.lng ?? 0
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { RouteStop } from "@/lib/helprTasks/api";

const state = vi.hoisted(() => ({
  calls: [] as unknown[][],
  rpc: [] as unknown[][],
  refuseLocation: true,
  viewHandedOver: null as string | null,
}));

vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/lib/declutter/position", () => ({
  currentPosition: async () => {
    if (state.refuseLocation) throw Object.assign(new Error("location_required"), { designedRefusal: true });
    return { lat: 30.5, lng: -91.15 };
  },
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: async (...a: unknown[]) => { state.rpc.push(a); return { data: { result: "picked_up" }, error: null }; } },
}));
vi.mock("@/lib/helprTasks/api", () => ({
  fetchMyDeliveryStrikes: async () => 0,
  fetchTaskView: async () => (state.viewHandedOver ? { handed_over_at: state.viewHandedOver, source_kind: "declutter" } : null),
  markPickedUp: async (...a: unknown[]) => { state.calls.push(["picked", ...a]); },
  markDelivered: vi.fn(),
  reportPickupNoShow: vi.fn(),
  uploadTaskPhoto: async (_u: string, taskId: string, f: File) => `u1/${taskId}/${f.name}`,
}));

import { toast } from "sonner";
import { StopActions } from "@/components/declutter/StopActions";

const STOP = {
  seq: 1, task_id: "t1", kind: "pickup", status: "accepted", title: "Blue mug", size: "small", area: "Downtown",
  address: "900 North 3rd Street", lat: 30.45, lng: -91.18, place: "door", items: [],
  slot_start: new Date(Date.now() - 5 * 60_000).toISOString(), slot_end: new Date(Date.now() + 25 * 60_000).toISOString(),
  arrive_at: null, late: false, leg_miles: 1, address_shows_at: null, handed_over_at: null,
} as unknown as RouteStop;

function show(stop: RouteStop) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(<QueryClientProvider client={qc}><StopActions stop={stop} userId="u1" /></QueryClientProvider>);
}

async function pickAndSend() {
  const input = screen.getByLabelText(/Picked up: a photo of the item, taken here/) as HTMLInputElement;
  fireEvent.change(input, { target: { files: [new File(["x"], "mug.jpg", { type: "image/jpeg" })] } });
  fireEvent.click(await screen.findByRole("button", { name: "Picked up" }));
}

beforeEach(() => {
  state.calls = [];
  state.rpc = [];
  state.refuseLocation = true;
  state.viewHandedOver = null;
  vi.mocked(toast.error).mockClear();
});

describe("DEC-196: a Helpr with location off can tap Picked up once the seller handed it over", () => {
  it("DEC-196: handed over (helpr_my_route), location refused: Picked up goes through with no location", async () => {
    show({ ...STOP, handed_over_at: "2026-12-06T15:00:00Z" } as RouteStop);
    await pickAndSend();
    await waitFor(() => expect(state.calls).toEqual([["picked", "t1", "u1/t1/mug.jpg", null]]));
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("DEC-196: handed over (only the task view knows yet), location refused: Picked up goes through", async () => {
    state.viewHandedOver = "2026-12-06T15:00:00Z";
    show(STOP);
    await new Promise((r) => setTimeout(r, 20));
    await pickAndSend();
    await waitFor(() => expect(state.calls).toEqual([["picked", "t1", "u1/t1/mug.jpg", null]]));
  });

  it("DEC-196: (control) handed over with location on still sends the location", async () => {
    state.refuseLocation = false;
    show({ ...STOP, handed_over_at: "2026-12-06T15:00:00Z" } as RouteStop);
    await pickAndSend();
    await waitFor(() => expect(state.calls).toEqual([["picked", "t1", "u1/t1/mug.jpg", { lat: 30.5, lng: -91.15 }]]));
  });

  it("DEC-196: (control) not handed over, location refused: nothing is sent and the Helpr is told", async () => {
    show(STOP);
    await pickAndSend();
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(state.calls).toEqual([]);
  });

  it("DEC-196: markPickedUp sends null lat and lng to helpr_task_picked_up for no location", async () => {
    const real = await vi.importActual<typeof import("@/lib/helprTasks/api")>("@/lib/helprTasks/api");
    await real.markPickedUp("t1", "u1/t1/mug.jpg", null);
    await real.markPickedUp("t2", "u1/t2/mug.jpg", { lat: 30.5, lng: -91.15 });
    expect(state.rpc).toEqual([
      ["helpr_task_picked_up", { p_task_id: "t1", p_photo_path: "u1/t1/mug.jpg", p_lat: null, p_lng: null }],
      ["helpr_task_picked_up", { p_task_id: "t2", p_photo_path: "u1/t2/mug.jpg", p_lat: 30.5, p_lng: -91.15 }],
    ]);
  });
});
