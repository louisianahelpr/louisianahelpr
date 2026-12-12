/**
 * Fix queue 1203, packet Q5-141: FTU-1283 (the "New delivery near you" notice opens that delivery) and FTU-1173
 * (the buyer's order-chat step line has no second button). The SQL half is proven in PGlite:
 * src/test/pglite/deliveryRaisePingsOnline.pglite.mjs (LINK_MIGRATION=skip is red).
 *
 * @mutate src/components/declutter/DeliverOpenList.tsx | named={t.task_id === named} | named={false}
 * @mutate src/components/declutter/DeliverOpenList.tsx | const gone = !!named && !shown && !list.some((t) => t.task_id === named) && list.length < OPEN_LIST_CAP; | const gone = false;
 * @mutate src/components/declutter/DeliverOpenList.tsx | && list.length < OPEN_LIST_CAP; | ;
 * @mutate src/components/declutter/DeliverOpenList.tsx | return useInRouterContext() ? <WithParam {...p} /> : | return <WithParam {...p} />; //
 * @mutate src/components/declutter/DeliverOpenList.tsx | setParams(next, { replace: true }); | void next;
 * @mutate src/components/declutter/DeliverOpenList.tsx | key={`${t.task_id}:${t.task_id === named}`} | key={t.task_id}
 * @mutate src/components/declutter/DeliverOpenTaskRow.tsx | useState(restored !== null \|\| named) | useState(restored !== null)
 * @mutate src/components/declutter/OrderTalkStep.tsx | step={view.next} action={null} /> | step={view.next} action="See the order" />
 * @mutate supabase/migrations/20261212010000_q5_141_delivery_notice_names_the_task.sql | '/declutter?view=deliver&task=' \|\| NEW.id::text | '/declutter?view=deliver'
 */
import { describe, expect, it, vi } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { render, act } from "@testing-library/react";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { blankComments } from "@/test/helpers/blankNonCode";
import { en } from "@/lib/i18n/en";
import { es } from "@/lib/i18n/es";
import type { OpenTask } from "@/lib/helprTasks/api";

vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: undefined }) }));
vi.mock("@/hooks/useFirstPayoutFee", () => ({
  useFirstPayoutFeeCents: () => 0, useFirstPayoutFeeKnown: () => true, useFirstPayoutFeeDollars: () => 0, useJobTakeHomeFeeDollars: () => 0,
}));
vi.mock("@/components/payouts/useHiredPayoutPrompt", () => ({ useHiredPayoutPrompt: () => ({ open: false, offer: async () => true, close: () => {} }) }));
vi.mock("@/integrations/supabase/client", () => {
  const read = { select: () => read, eq: () => read, maybeSingle: async () => ({ data: null, error: null }) };
  return { supabase: { rpc: async () => ({ data: null, error: null }), auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) }, from: () => read } };
});

import { DeliverOpenList } from "@/components/declutter/DeliverOpenList";

const OPEN = (id: string): OpenTask => ({
  task_id: id, source_kind: "declutter_delivery", size: "small", title: `Lamp ${id}`, pickup_area: "Mid-City", dropoff_area: "Baker, LA",
  trip_miles: 5, miles_to_pickup: 3, take_home_cents: 1200, open_until: "2099-10-18T15:00:00Z", latest_pickup_at: "2099-10-23T15:00:00Z",
});
const show = (search: string, ids: string[]) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[`/declutter${search}`]}><DeliverOpenList list={ids.map(OPEN)} blocked={false} /></MemoryRouter>
    </QueryClientProvider>,
  );
const qc = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
let nav: ReturnType<typeof useNavigate>;
let loc = "";
const Probe = () => { nav = useNavigate(); loc = useLocation().search; return null; };
const code = (p: string) => blankComments(readFileSync(join(process.cwd(), p), "utf8"));

describe("Q5-141 notice link and chat step", () => {
  it("FTU-1283: the delivery the notice named opens at its time picker and is outlined; the others stay folded", () => {
    show("?view=deliver&task=t2", ["t1", "t2", "t3"]);
    const cards = [...document.querySelectorAll("[data-open-list] > li")];
    expect(cards).toHaveLength(3);
    expect(cards.map((c) => c.hasAttribute("data-open-task-named"))).toEqual([false, true, false]);
    expect(cards.map((c) => !!c.querySelector("[data-choose-pickup-time]"))).toEqual([true, false, true]);
    expect(document.querySelector("[data-open-task-gone]")).toBeNull();
  });

  it("FTU-1283: a task that is no longer open says so, in English and Spanish", () => {
    show("?view=deliver&task=zzz", ["t1"]);
    expect(document.querySelector("[data-open-task-gone]")?.textContent).toBe("That delivery was taken or closed.");
    expect(document.querySelectorAll("[data-open-task-named]")).toHaveLength(0);
    expect(en["ddv.q5141.taskGone"]).toBe("That delivery was taken or closed.");
    expect(es["ddv.q5141.taskGone"]).toBe("Esa entrega ya la tomaron o se cerró.");
  });

  it("FTU-1283: no ?task= leaves the list as it was", () => {
    show("?view=deliver", ["t1"]);
    expect(document.querySelector("[data-open-task-gone]")).toBeNull();
    expect(document.querySelector("[data-open-task-named]")).toBeNull();
    expect(document.querySelector("[data-choose-pickup-time]")).not.toBeNull();
  });

  it("FTU-1283: renders with no router around it (the other Deliver views mount it bare)", () => {
    render(<QueryClientProvider client={qc()}><DeliverOpenList list={["t1", "t2"].map(OPEN)} blocked={false} /></QueryClientProvider>);
    expect(document.querySelectorAll("[data-open-list] > li")).toHaveLength(2);
    expect(document.querySelector("[data-open-task-gone]")).toBeNull();
  });

  it("FTU-1283: tapping the notice while already on the tab opens that card, and the task param leaves the URL", () => {
    render(
      <QueryClientProvider client={qc()}>
        <MemoryRouter initialEntries={["/declutter?view=deliver"]}><Probe /><DeliverOpenList list={["t1", "t2"].map(OPEN)} blocked={false} /></MemoryRouter>
      </QueryClientProvider>,
    );
    expect(document.querySelector("[data-open-task-named]")).toBeNull();
    act(() => nav("/declutter?view=deliver&task=t2"));
    const cards = [...document.querySelectorAll("[data-open-list] > li")];
    expect(cards.map((c) => c.hasAttribute("data-open-task-named"))).toEqual([false, true]);
    expect(cards.map((c) => !!c.querySelector("[data-choose-pickup-time]"))).toEqual([true, false]);
    expect(loc).not.toContain("task=");
  });

  it("FTU-1283: a full 50-row list never claims a delivery is gone, and a taken one does not flash the line", () => {
    const ids = Array.from({ length: 50 }, (_, i) => `a${i}`);
    show("?view=deliver&task=late", ids);
    expect(document.querySelector("[data-open-task-gone]")).toBeNull();
    document.body.innerHTML = "";
    const view = render(
      <QueryClientProvider client={qc()}>
        <MemoryRouter initialEntries={["/declutter?view=deliver&task=t2"]}><DeliverOpenList list={["t1", "t2"].map(OPEN)} blocked={false} /></MemoryRouter>
      </QueryClientProvider>,
    );
    view.rerender(
      <QueryClientProvider client={qc()}>
        <MemoryRouter initialEntries={["/declutter?view=deliver&task=t2"]}><DeliverOpenList list={["t1"].map(OPEN)} blocked={false} /></MemoryRouter>
      </QueryClientProvider>,
    );
    expect(document.querySelector("[data-open-task-gone]")).toBeNull();
  });

  it("FTU-1283: the newest offer function links the task id, in its own migration", () => {
    const dir = join(process.cwd(), "supabase/migrations");
    const f = readdirSync(dir).filter((n) => n.endsWith(".sql")).sort().filter((n) => readFileSync(join(dir, n), "utf8").includes("FUNCTION public.helpr_task_offer_online"));
    const newest = readFileSync(join(dir, f[f.length - 1]!), "utf8");
    expect(f[f.length - 1]).toBe("20261212010000_q5_141_delivery_notice_names_the_task.sql");
    expect(newest).toContain("'/declutter?view=deliver&task=' || NEW.id::text");
  });

  it("FTU-1173: the buyer's step line in the order chat has no button duplicating See the order", () => {
    const s = code("src/components/declutter/OrderTalkStep.tsx");
    expect(s).toContain('step={view.next} action={null} />');
    expect(s).not.toContain('action="');
  });
});
