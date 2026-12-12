/**
 * Q5-20: Declutter delivery, Helpr and seller-delivery screens.
 * @mutate src/hooks/useNow.ts | setNow(Date.now()) | void 0
 * @mutate src/components/declutter/DeclutterNoHelpr.tsx | if (now < new Date(slotStart) | if (Date.now() < new Date(slotStart)
 * @mutate src/components/declutter/StopActions.tsx | if (now < awayFrom) { | if (Date.now() < awayFrom) {
 * @mutate src/components/declutter/GoOnlineCard.tsx | isOnline(status.data, now) | isOnline(status.data)
 * @mutate src/lib/i18n/enDeclDeliver.ts | "You backed out of or missed 3 | "You backed out of 3
 * @mutate src/components/declutter/DeliveryRoute.tsx | today ? "ddw.route.dropAbout" : "ddw.route.dropAboutDay" | today ? "ddw.route.dropAbout" : "ddw.route.dropAbout"
 * @mutate src/lib/i18n/enDeclDeliver.ts | the delivery goes to another Helpr and you get a strike | tap Back out above and you get a strike
 * @mutate src/components/declutter/DeliveryRoute.tsx | <Button asChild variant="outline" | <a data-x variant="outline"
 * @mutate src/components/declutter/DeliveryRaisePanel.tsx | look="bare" | data-x="1"
 * @mutate docs/specs/declutter-seller-delivery.md | paid_order_not_cancellable | refunds
 */
import { readFileSync } from "node:fs";
import { describe, expect, it, vi, afterEach } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useNow } from "@/hooks/useNow";
import { enDeclDeliver } from "@/lib/i18n/enDeclDeliver";
import { esDeclDeliver } from "@/lib/i18n/esDeclDeliver";

const read = (p: string) => readFileSync(p, "utf8");
const dir = "src/components/declutter/";

afterEach(() => vi.useRealTimers());

describe("DEC-219 time-gated controls tick", () => {
  it("DEC-219: useNow moves forward on its own", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-11T10:00:00Z"));
    const { result } = renderHook(() => useNow(30_000));
    const first = result.current;
    act(() => { vi.advanceTimersByTime(31_000); });
    expect(result.current - first).toBeGreaterThanOrEqual(30_000);
  });
  it("DEC-219: the seller, Helpr and Go online checks read the ticking clock, not Date.now()", () => {
    expect(read(dir + "DeclutterNoHelpr.tsx")).toContain("if (now < new Date(slotStart)");
    const stop = read(dir + "StopActions.tsx");
    expect(stop).toContain("now < new Date(slotStart)");
    expect(stop).toContain("if (now < awayFrom) {"); // FTU-1289 (dfix-a-1212): the no-show report's own clock
    expect(stop).toContain("pickupOpensAt(stop.slot_start, now)");
    expect(read(dir + "GoOnlineCard.tsx")).toContain("isOnline(status.data, now)");
  });
});

describe("FTU-1003 Helpr who missed it", () => {
  it("FTU-1003: the no-show answer matches the report flow (no Back out button exists then)", () => {
    expect(enDeclDeliver["ddw.nh.missedIt"]).toMatch(/another Helpr/);
    expect(enDeclDeliver["ddw.nh.missedIt"]).not.toMatch(/Back out/);
    expect(esDeclDeliver["ddw.nh.missedIt"]).not.toMatch(/Retirarme/);
    expect(esDeclDeliver["ddw.nh.missedIt"]).toBeTruthy();
    expect(read(dir + "DeclutterNoHelpr.tsx")).toContain('t("ddw.nh.missedIt")');
  });
});

describe("DEC-227 + FTU-1009 + FTU-1291 copy", () => {
  it("FTU-1009 FTU-1291 DEC-227: back-out limit says backed out of or missed", () => {
    expect(enDeclDeliver["ddw.sug.tooManyReleases"]).toBe("You backed out of or missed 3 deliveries this week. You can take new ones again in a few days.");
    expect(esDeclDeliver["ddw.sug.tooManyReleases"]).toMatch(/no llegó/);
  });
  // FTUD-345 (12-11) replaced the vague "more on your way" toggle with plain "more stops" wording.
  it("DEC-227: the toggle is one plain pair, show and hide", () => {
    expect(enDeclDeliver["ddw.open.ways"]).toBe("Add more stops on this trip");
    expect(enDeclDeliver["ddw.open.hideWays"]).toBe("Hide more stops");
  });
});

describe("DEC-225 spec follows Q2477", () => {
  it("DEC-225: no refund-on-cancel or 3 asks per side", () => {
    const s = read("docs/specs/declutter-seller-delivery.md");
    expect(s).toContain("paid_order_not_cancellable");
    expect(s).toContain("Q2477");
    expect(s).not.toMatch(/up to 3 asks per side/);
    expect(s).not.toMatch(/the buyer cancels for their own reason/);
  });
});

describe("DEC-228 + FTU-1294 shared controls and drop-off day", () => {
  it("DEC-228: Open in Maps is the shared Button, the raise amount the shared Input", () => {
    const r = read(dir + "DeliveryRoute.tsx");
    expect(r).toContain('<Button asChild variant="outline"');
    expect(r).not.toMatch(/<a href=\{maps\.href\}[^>]*\n\s*className=/);
    const raise = read(dir + "DeliveryRaisePanel.tsx");
    expect(raise).toContain('<Input\n                look="bare"');
    expect(raise).not.toMatch(/<input\b/);
  });
  it("FTU-1294: drop-off and return times name the day when not today", () => {
    const r = read(dir + "DeliveryRoute.tsx");
    expect(r).toContain('whenText("drop", s.arrive_at)');
    expect(r).toContain('whenText("return", s.arrive_at)');
    expect(r).toContain('"ddw.route.dropAboutDay"');
    expect(r).toContain('"ddv.route.returnWhenDay"');
    expect(enDeclDeliver["ddw.route.dropAboutDay"]).toContain("{day}");
    expect(esDeclDeliver["ddw.route.dropAboutDay"]).toContain("{day}");
  });
});

describe("DEC-220 already fixed", () => {
  it("DEC-220: the move button hides once used or started", () => {
    const m = read(dir + "SellerMoveHelprPickup.tsx");
    expect(m).toContain("if (movedAlready || started)");
  });
});
