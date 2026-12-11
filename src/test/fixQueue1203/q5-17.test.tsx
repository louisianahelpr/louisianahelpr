/**
 * Q5-17 (Declutter, after payment: order status and handover): DEC-187, DEC-189, DEC-190, DEC-191 (FTU-0834, FTU-1176),
 * DEC-192. DEC-194 (old handoff-code columns) is not in this branch.
 *
 * @mutate src/components/declutter/DeclutterNoShowAnswer.tsx | porch ? "dns.saysNotOut" : "dns.saysNoShow" | "dns.saysNoShow"
 * @mutate src/components/declutter/DeclutterHandoverViews.tsx | const from = orderWhen(slotStart); | const from = meet ? t("dho.meetingTime") : t("dho.pickupTime");
 * @mutate src/components/declutter/DeclutterMeetup.tsx | t("dmt.fromHourWhen" | t("dmt.fromHour"
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";

const state = vi.hoisted(() => ({ handover: {} as Record<string, unknown> }));
vi.mock("@/lib/declutter/handover", () => ({
  fetchMyHandover: async () => state.handover,
  answerNoShow: async () => undefined,
}));

import { NoShowAnswer } from "@/components/declutter/DeclutterNoShowAnswer";
import { enDeclBuy } from "@/lib/i18n/enDeclBuy";
import { esDeclPanels } from "@/lib/i18n/esDeclPanels";
import { blankComments } from "@/test/helpers/blankNonCode";

const read = (p: string) => blankComments(readFileSync(p, "utf8"));
const reported = { no_show_reported_at: "2026-10-30T10:00:00Z", no_show_answer_by: "2026-10-31T10:00:00Z" };
function show(side: "buyer" | "seller", porch = false) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><NoShowAnswer orderId="o1" side={side} delivery={false} free={false} porch={porch} /></QueryClientProvider>);
}
beforeEach(() => { state.handover = reported; });
afterEach(() => cleanup());

describe("Q5-17", () => {
  it("DEC-189: a porch seller reads that it wasn't out, and answers with I put it out", async () => {
    show("seller", true);
    expect(await screen.findByText("The buyer says it wasn't out.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "I put it out" })).toBeInTheDocument();
    expect(screen.queryByText(/didn't show/)).toBeNull();
    expect(esDeclPanels["dns.saysNotOut"]).toBeTruthy();
    expect(esDeclPanels["dns.putItOut"]).toBeTruthy();
  });

  it("DEC-189: a door seller still reads the meeting words", async () => {
    show("seller", false);
    expect(await screen.findByText("The buyer says you didn't show.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "I was there" })).toBeInTheDocument();
  });

  it("DEC-192: the buyer's Details box does not repeat the card head's deadline", async () => {
    show("buyer");
    const told = await screen.findByRole("status");
    expect(told.textContent).not.toMatch(/You told us|has until/);
    expect(told.textContent).toContain("If they don't, you get everything back and they get a strike.");
  });

  it("DEC-190: the seller's wait line and the meetup line name the clock time", () => {
    const views = read("src/components/declutter/DeclutterHandoverViews.tsx");
    expect(views).toContain("const from = orderWhen(slotStart);");
    expect(views).not.toContain('t("dho.pickupTime")');
    const meetup = read("src/components/declutter/DeclutterMeetup.tsx");
    expect(meetup).toContain('t("dmt.fromHourWhen", { when: orderWhen(gotItOpensAt(slotStart)) })');
    expect(enDeclBuy["dmt.fromHourWhen"]).toBe('"I\'m here" opens {when}, an hour before you meet.');
    expect(esDeclPanels["dmt.fromHourWhen"]).toContain("{when}");
  });

  it("DEC-191 / FTU-0834 / FTU-1176: every card's one finishing button is md and full width", () => {
    const views = read("src/components/declutter/DeclutterHandoverViews.tsx");
    expect(views).toContain('variant="primary" size="md" className="w-full" disabled={pickedUp.isPending}');
    expect(views).toContain('variant="primary" size="md" className="w-full" disabled={confirm.isPending}');
    expect(views).toContain('variant={posted ? "outline" : "primary"} size="md" className="w-full"');
    expect(read("src/components/declutter/DeclutterNoShowAnswer.tsx")).toContain('<Button type="button" size="md" className="w-full rounded-full"');
  });

  it("DEC-187: the porch buyer has one main button; the pickup photo sits inside the I got it sheet", () => {
    const views = read("src/components/declutter/DeclutterHandoverViews.tsx");
    expect(views).toContain("photo={porchBuyer ? <GotItPickupPhoto");
    expect(views).not.toMatch(/order\.side === "buyer" && <PorchPanel/);
    expect(views).not.toContain("data-pickup-photo-button");
  });
});
