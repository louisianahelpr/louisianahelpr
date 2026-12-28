/**
 * Board 141, Declutter side: the refund request panel on a handed-over order (migration 20261026155251).
 * The rules and every amount are proven in SQL by src/test/pglite/declutterRefundRequests.pglite.mjs; this
 * proves the panel shows the SERVER's amounts, starts the seller's offer EMPTY (owner 2026-10-21), sends
 * exactly what the member chose, and offers Report a problem only after the seller says no.
 *
 * Deep audit 2026-10-28 B-5 (#5): the full refund is less than the payment (the card network keeps its part); the buyer
 * is told why in words wherever that amount is shown, with no fee name or figure (membersSeeNoFeeWords scans the copy).
 * @mutate src/components/declutter/DeclutterRefundRequest.tsx | {reason === "not_received" ? "" : <> <span data-full-refund-why="">{notAsDescribed ? everythingWhy(v.delivery_kept_cents) : fullRefundWhy(v.delivery_kept_cents)}</span></>}{" "} | {" "}
 * @mutate src/components/declutter/DeclutterRefundRequest.tsx | {reason === "not_received" ? "" : <> <span data-full-refund-why="">{notAsDescribed ? everythingWhy(v.delivery_kept_cents) : fullRefundWhy(v.delivery_kept_cents)}</span></>}{" "} | {reason === "not_received" ? "" : <> <span data-full-refund-why="">{t("drf.fullWhy")}</span></>}{" "}
 * @mutate src/components/declutter/DeclutterRefundRequest.tsx | const fullRefundWhy = (deliveryKeptCents: number) => t(deliveryKeptCents > 0 ? "drf.fullWhyItem" : "drf.fullWhy"); | const fullRefundWhy = (deliveryKeptCents: number) => t(deliveryKeptCents > 0 ? "drf.fullWhy" : "drf.fullWhy");
 * @mutate src/components/declutter/DeclutterRefundRequest.tsx | : everythingBack(v) ? everythingWhy(v.delivery_kept_cents) : fullRefundWhy(v.delivery_kept_cents)}</span> | : ""}</span>
 * @mutate src/components/declutter/DeclutterRefundRequest.tsx | : everythingBack(v) ? everythingWhy(v.delivery_kept_cents) : fullRefundWhy(v.delivery_kept_cents)}</span> | : t("drf.fullWhy")}</span>
 * @mutate src/components/declutter/DeclutterRefundRequest.tsx | r.return_keeps_delivery \|\| v.delivery_kept_cents > 0 ? | false ?
 * @mutate src/components/declutter/DeclutterRefundRequest.tsx |   const [amount, setAmount] = useState(""); |   const [amount, setAmount] = useState("10");
 * @mutate src/components/declutter/DeclutterRefundRequest.tsx |       return answerRefund(r?.id ?? "", choice ?? "decline", choice === "part" ? offerCents : null, choice === "full" ? "" : sideNote, paths); |       return answerRefund(r?.id ?? "", choice ?? "decline", offerCents, choice === "full" ? "" : sideNote, paths);
 * A3-74 (audit 11-01; lead 11-01 48 h): the seller's optional words on a part offer or a no; the buyer reads them; both
 * sides are told when Louisiana Helpr usually decides. Server: src/test/pglite/declutterRefundSellerSide.pglite.mjs.
 * @mutate src/components/declutter/DeclutterRefundRequest.tsx | choice === "part" ? offerCents : null, choice === "full" ? "" : sideNote, paths); | choice === "part" ? offerCents : null, "", paths);
 * @mutate src/components/declutter/DeclutterRefundRequest.tsx |       {(choice === "part" \|\| choice === "decline") && ( |       {false && (
 * @mutate src/components/declutter/DeclutterRefundRequest.tsx | {t("drf.toAdmin")}{decidesBy(r.decide_by)}</p>; | {t("drf.toAdmin")}</p>;
 * @mutate src/components/declutter/DeclutterRefundRequest.tsx | {t("drf.toAdminSeller")}{decidesBy(r.decide_by)}</p>; | {t("drf.toAdminSeller")}</p>;
 * @mutate src/components/declutter/DeclutterRefundRequest.tsx | amount: refundDollars(r.offer_cents ?? 0) })}</p>\n          <SellerSideShown note={r.seller_note} photos={r.seller_photo_paths} who={who} /> | amount: refundDollars(r.offer_cents ?? 0) })}</p>
 * @mutate src/components/declutter/DeclutterRefundRequest.tsx | : ""}\n          </p>\n          <SellerSideShown note={r.seller_note} photos={r.seller_photo_paths} who={who} /> | : ""}\n          </p>
 * @mutate src/lib/i18n/enDeclRefund.ts | "drf.decideBy": "We usually decide within 2 days (by {when}).", | "drf.decideBy": "We decide soon.",
 * @mutate src/components/declutter/DeclutterRefundRequest.tsx |           {canReport && <DeclutterRefundAskUs | {true && <DeclutterRefundAskUs
 * D2-5 (audit 1b #5): a request Louisiana Helpr decided says so on both sides, never "is looking" or "said no".
 * @mutate src/components/declutter/DeclutterRefundRequest.tsx |       if (r.admin_decided) return <p | if (false) return <p
 * @mutate src/components/declutter/DeclutterRefundRequest.tsx |   if (r.status === "declined" && r.admin_decided) return | if (false) return
 * @mutate src/components/declutter/DeclutterRefundRequest.tsx |   const decided = r.admin_decided ? t(side === "buyer" ? "drr.decidedYou" : "drr.decidedBuyer") + " " : ""; |   const decided = "";
 * @mutate src/components/declutter/DeclutterRefundRequest.tsx |       <Button type="button" variant="primary" size="sm" disabled={send.isPending \|\| !choice \|\| (choice === "part" && (offerCents === null \|\| offerCents >= v.items_cents)) \|\| (choice === "full" && !neverGotIt && !pickArgs)} onClick={() => setAskingSend(true)}> |       <Button type="button" variant="primary" size="sm" disabled={send.isPending} onClick={() => setAskingSend(true)}>
 *
 * Audit 1028 part 2, D2-15: both pick-one lists are the app's RadioCardList (no browser radios), and the amount box
 * is capped to a money field's width.
 * BUY-27: the seller answers with the buyer's photos in front of them; the form uploaded them and nothing showed them.
 * @mutate src/components/declutter/DeclutterRefundRequest.tsx |       <ProblemPhotos paths={r.photo_paths ?? []} />\n |
 * @mutate src/components/declutter/DeclutterRefundRequest.tsx | const amountInput = `${input} max-w-[12rem]`; | const amountInput = input;
 * @mutate src/components/declutter/DeclutterRefundRequest.tsx |           label={t("drr.whatsWrong")} |           label="Reason"
 * @mutate src/components/declutter/DeclutterRefundRequest.tsx |         label={t("drf.yourAnswer")} |         label="Answer"
 * @mutate src/components/declutter/DeclutterRefundRequest.tsx |           onChange={(k, via) => { if (via === "click") hapticLight(); setReason(k as RefundReason); }} |           onChange={() => undefined}
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { RefundRequestView } from "@/lib/declutter/refundRequests";

const state = vi.hoisted(() => ({
  view: null as unknown,
  asked: [] as unknown[][],
  answered: [] as unknown[][],
  offers: [] as unknown[][],
  returned: [] as unknown[][],
  withdrawn: [] as unknown[][],
  /** D2-7: whether declutter_ask_refund takes photos (problemPhotos.ts; off until it does), and what was uploaded. */
  refundPhotos: false,
  uploaded: [] as unknown[][],
  accepted: [] as unknown[][],
}));
vi.mock("@/lib/declutter/refundReturns", async (orig) => {
  const real = await orig<typeof import("@/lib/declutter/refundReturns")>();
  return { ...real, acceptRefundWithReturn: async (...a: unknown[]) => { state.accepted.push(a); return { result: "returning" }; } };
});
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
// D2-11: who made the handover (declutter_my_handover); the card's handover row.
const handover = vi.hoisted(() => ({ row: { confirmed_by: "auto", picked_up_at: null } as { confirmed_by: string | null; picked_up_at: string | null } }));
// FTU-0850: no pickup spot of this seller is waiting to be confirmed.
vi.mock("@/lib/declutter/confirmSpot", () => ({ UNCONFIRMED_SPOTS_KEY: ["declutter", "unconfirmed-spots"], fetchUnconfirmedSpots: async () => [], confirmPickupSpot: async () => undefined }));
vi.mock("@/lib/declutter/problemPhotos", () => ({
  PROBLEM_PHOTO_MAX: 3,
  PROBLEM_FORM_PHOTOS_READY: false,
  get REFUND_FORM_PHOTOS_READY() { return state.refundPhotos; },
}));
vi.mock("@/lib/declutter/handover", () => ({
  fetchMyHandover: async (orderId: string) => ({ order_id: orderId, ...handover.row }),
  handoverPhotoUrl: async (p: string) => `https://unit-test.invalid/storage/v1/object/sign/job-photos/${p}`,
  uploadProblemPhoto: async (orderId: string, f: File) => { state.uploaded.push([orderId, f.name]); return `me/declutter/problem/${orderId}/${f.name}`; },
}));
vi.mock("@/lib/declutter/refundRequests", async (orig) => {
  const real = await orig<typeof import("@/lib/declutter/refundRequests")>();
  return {
    ...real,
    fetchRefundRequestView: async () => state.view,
    askRefund: async (...a: unknown[]) => { state.asked.push(a); return { result: "asked" }; },
    answerRefund: async (...a: unknown[]) => { state.answered.push(a); return { result: "offered" }; },
    answerRefundOffer: async (...a: unknown[]) => { state.offers.push(a); return { result: "refunded" }; },
    withdrawRefund: async (...a: unknown[]) => { state.withdrawn.push(a); return { result: "withdrawn" }; },
    confirmItemReturned: async (...a: unknown[]) => { state.returned.push(a); return { result: "refunded" }; },
  };
});

import { DeclutterRefundPanel } from "./DeclutterRefundRequest";

const BASE: RefundRequestView = {
  order_id: "o1", side: "buyer", handed_over: true, window_ends_at: "2026-10-24T18:00:00Z",
  can_ask: true, can_report: true, items_cents: 4000, full_refund_cents: 4120, delivery_kept_cents: 0, request: null,
};
const REQ = {
  id: "r1", status: "open" as const, reason: "damaged" as const, note: "The leg is cracked.", answer_by: "2026-10-24T18:00:00Z",
  offer_cents: null, offer_answer_by: null, declined_at: null, return_by: null, returned_at: null, report_until: null, refund_cents: null, refund_status: null,
  created_at: "2026-10-23T18:00:00Z",
};

function show(view: RefundRequestView, who = "Nikki") {
  state.view = view;
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <DeclutterRefundPanel orderId="o1" who={who} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  handover.row = { confirmed_by: "auto", picked_up_at: null };
  state.asked = [];
  state.answered = [];
  state.offers = [];
  state.returned = [];
  state.withdrawn = [];
  state.uploaded = [];
  state.accepted = [];
});

// Audit 2026-10-30 DB-11: "Take it back" ended the refund request in one tap, with no word on what follows.
// @mutate src/components/declutter/DeclutterRefundRequest.tsx | disabled={withdraw.isPending} onClick={() => setConfirmWithdraw(true)}>{t("drf.cancelReq")}</Button> | disabled={withdraw.isPending} onClick={() => withdraw.mutate()}>{t("drf.cancelReq")}</Button>
// @mutate src/components/declutter/DeclutterRefundRequest.tsx |             {t("drf.withdrawBody", { who: cap(who) })} |             {""}
async function sendAnswer() {
  fireEvent.click(screen.getByRole("button", { name: "Send answer" }));
  const sheet = await screen.findByRole("dialog");
  fireEvent.click(within(sheet).getByRole("button", { name: "Send answer" }));
}

describe("the seller's answer shows the buyer's photos", () => {
  it("each photo is a signed link beside the buyer's words", async () => {
    show({ ...BASE, side: "seller", can_ask: false, can_report: false, request: { ...REQ, photo_paths: ["b/declutter/problem/o1/a.jpg", "b/declutter/problem/o1/b.jpg"] } });
    expect(await screen.findByAltText("Problem photo 1")).toHaveAttribute("src", "https://unit-test.invalid/storage/v1/object/sign/job-photos/b/declutter/problem/o1/a.jpg");
    expect(await screen.findByAltText("Problem photo 2")).toHaveAttribute("src", "https://unit-test.invalid/storage/v1/object/sign/job-photos/b/declutter/problem/o1/b.jpg");
  });
});

// BUY-10 (buying audit 10-30 #10): Take $X and Ask Louisiana Helpr to decide were one tap and final.
// @mutate src/components/declutter/DeclutterRefundRequest.tsx | disabled={offer.isPending} onClick={() => setAnswering("take")}> | disabled={offer.isPending} onClick={() => offer.mutate(true)}>
// @mutate src/components/declutter/DeclutterRefundRequest.tsx | disabled={offer.isPending} onClick={() => setAnswering("ask")}> | disabled={offer.isPending} onClick={() => offer.mutate(false)}>
// @mutate src/components/declutter/DeclutterRefundRequest.tsx |             onConfirm={() => offer.mutate(answering === "take", { onSettled: () => setAnswering(null) })} |             onConfirm={() => offer.mutate(true, { onSettled: () => setAnswering(null) })}
describe("DeclutterRefundPanel: answering a part refund asks first (BUY-10)", () => {
  const OFFERED = { ...REQ, status: "offered" as const, offer_cents: 1500, offer_answer_by: "2026-10-25T18:00:00Z" };
  it("Take $15 opens a sheet saying what ends; Not now sends nothing; the sheet's button takes it", async () => {
    show({ ...BASE, can_ask: false, request: OFFERED });
    fireEvent.click(await screen.findByRole("button", { name: "Take $15" }));
    const sheet = await screen.findByRole("dialog");
    expect(sheet).toHaveTextContent("Take $15 back?");
    expect(sheet).toHaveTextContent("$15 comes back to you the way you paid, and you keep the item. This ends your refund request.");
    fireEvent.click(within(sheet).getByRole("button", { name: "Not now" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(state.offers).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Take $15" }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Take $15" }));
    await waitFor(() => expect(state.offers).toEqual([["r1", true]]));
  });

  it("Ask Louisiana Helpr to decide says the offer ends, and sends a no only from the sheet", async () => {
    show({ ...BASE, can_ask: false, request: OFFERED });
    fireEvent.click(await screen.findByRole("button", { name: "Ask Louisiana Helpr to decide" }));
    const sheet = await screen.findByRole("dialog");
    expect(sheet).toHaveTextContent("Nikki's offer of $15 ends, and Louisiana Helpr decides what, if anything, comes back to you.");
    expect(state.offers).toEqual([]);
    fireEvent.click(within(sheet).getByRole("button", { name: "Ask Louisiana Helpr" }));
    await waitFor(() => expect(state.offers).toEqual([["r1", false]]));
  });
});

describe("DeclutterRefundPanel: taking a refund request back asks first (DB-11)", () => {
  it("Take it back opens a sheet that says what follows; Keep my request sends nothing; the sheet's button withdraws", async () => {
    show({ ...BASE, can_ask: false, request: REQ });
    fireEvent.click(await screen.findByRole("button", { name: "Take back my request" }));
    const sheet = await screen.findByRole("dialog");
    expect(sheet).toHaveTextContent("Take back your refund request?");
    expect(sheet).toHaveTextContent("Nikki is told, and is paid once the sale is final. You can't ask for a refund on this sale again.");
    expect(state.withdrawn).toEqual([]);
    fireEvent.click(within(sheet).getByRole("button", { name: "Keep my request" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(state.withdrawn).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Take back my request" }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Take it back" }));
    await waitFor(() => expect(state.withdrawn).toEqual([["r1"]]));
  });
});

// Audit 1028 part 2, D2-11: "Never got it" was offered after the buyer tapped "I got it".
// @mutate src/components/declutter/DeclutterRefundRequest.tsx |   const buyerHasIt = handover.data?.confirmed_by === "buyer" \|\| (!!handover.data?.picked_up_at && !handover.data?.seller_confirmed_at); |   const buyerHasIt = false;
describe("DeclutterRefundPanel: the reasons fit the handover (D2-11)", () => {
  const reasonLabels = () => screen.getAllByRole("radio").map((r) => r.textContent);
  it("after the buyer's I got it or pickup photo: no Never got it", async () => {
    for (const row of [{ confirmed_by: "buyer", picked_up_at: null }, { confirmed_by: "auto", picked_up_at: "2026-10-23T18:00:00Z" }]) {
      handover.row = row;
      const { unmount } = show(BASE);
      fireEvent.click(await screen.findByRole("button", { name: "Ask for a refund" }));
      await waitFor(() => expect(reasonLabels()).toEqual(["Not as described", "Damaged"]));
      unmount();
    }
  });

  it("paid automatically, the buyer never said they had it: Never got it stays", async () => {
    show(BASE);
    fireEvent.click(await screen.findByRole("button", { name: "Ask for a refund" }));
    await screen.findAllByRole("radio");
    expect(reasonLabels()).toEqual(["Not as described", "Damaged", "Never got it"]);
  });
});

describe("DeclutterRefundPanel: the app's radio style and a money-sized amount box (D2-15)", () => {
  it("buyer: the reasons are one RadioCardList, no browser radios", async () => {
    show(BASE);
    fireEvent.click(await screen.findByRole("button", { name: "Ask for a refund" }));
    const group = screen.getByRole("radiogroup", { name: "What's wrong?" });
    expect(group.querySelectorAll("button[role=radio]").length).toBe(3);
    expect(document.querySelectorAll("input[type=radio]").length).toBe(0);
    const damaged = screen.getByRole("radio", { name: "Damaged" });
    fireEvent.click(damaged);
    expect(damaged.getAttribute("aria-checked")).toBe("true");
  });

  it("seller: full, part and no are one RadioCardList with their sub lines; the amount box is capped", async () => {
    show({ ...BASE, side: "seller", can_ask: false, can_report: false, request: REQ });
    const group = await screen.findByRole("radiogroup", { name: "Your answer" });
    expect([...group.querySelectorAll("button[role=radio]")].map((b) => b.querySelector("span.font-semibold")?.textContent)).toEqual([
      "Refund in full", "Offer part of it", "I don't agree",
    ]);
    expect(document.querySelectorAll("input[type=radio]").length).toBe(0);
    fireEvent.click(screen.getByRole("radio", { name: /Offer part of it/ }));
    const box = screen.getByLabelText(/How much back\?/);
    expect(box.className.split(/\s+/)).toContain("max-w-[12rem]");
  });
});

describe("DeclutterRefundPanel", () => {
  it("buyer: asks with the reason and words chosen, and sees the server's full-refund amount", async () => {
    show(BASE);
    fireEvent.click(await screen.findByRole("button", { name: "Ask for a refund" }));
    expect(screen.getByText(/A full refund is \$41\.20/)).toBeTruthy();
    // #5: why it is less than what was paid, in words, never a fee figure.
    const why = document.querySelector("[data-full-refund-why]")!;
    expect(why.textContent).toBe("That's all you paid, less the small part the card network kept for the payment, which it doesn't give back.");
    expect(why.textContent).not.toMatch(/\$|\d|fee/i);
    fireEvent.click(screen.getByRole("radio", { name: "Damaged" }));
    fireEvent.change(screen.getByLabelText("Tell Nikki what's wrong (needed)"), { target: { value: "  The leg is cracked.  " } });
    fireEvent.click(screen.getByRole("button", { name: "Send to the seller" }));
    await waitFor(() => expect(state.asked).toEqual([["o1", "damaged", "The leg is cracked.", []]]));
  });

  // V-622 (owner 2026-12-22): not as described = the buyer gets everything back and the seller covers it. The amounts are
  // proven in SQL by src/test/pglite/v622NotAsDescribedFullRefund.pglite.mjs.
  // @mutate src/components/declutter/DeclutterRefundRequest.tsx | const notAsDescribed = reason === "not_as_described" && | const notAsDescribed = false &&
  // @mutate src/components/declutter/DeclutterRefundRequest.tsx | v.full_refund_cents >= v.never_got_it_refund_cents; | false;
  // @mutate src/components/declutter/DeclutterRefundRequest.tsx | const sellerCovers = v.request?.reason === "not_as_described" && everythingBack(v); | const sellerCovers = false;
  // @mutate supabase/migrations/20261222200400_v622_not_as_described_full_refund.sql | CASE WHEN r.reason = 'not_as_described' THEN 'not_as_described' ELSE | CASE WHEN r.reason = 'not_as_described' THEN 'refund_request_full' ELSE
  // @mutate supabase/migrations/20261222200400_v622_not_as_described_full_refund.sql | WHERE f.order_id = p_order_id AND f.reason <> 'not_as_described')) THEN y.paid | WHERE f.id = q.refund_id AND f.reason = 'refund_request_full')) THEN y.paid
  const NAD = { ...REQ, reason: "not_as_described" as const };
  it("V-622: the buyer asking about an item not as described sees everything back; damaged still says why it is less", async () => {
    show({ ...BASE, never_got_it_refund_cents: 4270 });
    fireEvent.click(await screen.findByRole("button", { name: "Ask for a refund" }));
    fireEvent.click(screen.getByRole("radio", { name: "Not as described" }));
    expect(screen.getByText(/A full refund is \$42\.70/)).toBeTruthy();
    expect(document.querySelector("[data-full-refund-why]")?.textContent).toBe("That's everything you paid.");
    fireEvent.click(screen.getByRole("radio", { name: "Damaged" }));
    expect(screen.getByText(/A full refund is \$41\.20/)).toBeTruthy();
    expect(document.querySelector("[data-full-refund-why]")?.textContent).toMatch(/less the small part/);
  });
  it("V-622: while it goes back the buyer reads everything they paid", async () => {
    show({ ...BASE, can_ask: false, full_refund_cents: 4270, never_got_it_refund_cents: 4270, request: { ...NAD, status: "returning", return_by: "2026-10-26T18:00:00Z" } });
    await screen.findByText(/agreed to refund you \$42\.70/);
    expect(document.querySelector("[data-full-refund-why]")?.textContent).toBe("That's everything you paid.");
  });
  it("V-622: the seller reads that they cover the card network's part, before answering and before confirming", async () => {
    const seller = { ...BASE, side: "seller" as const, can_ask: false, can_report: false, full_refund_cents: 4270, never_got_it_refund_cents: 4270 };
    const first = show({ ...seller, request: NAD });
    expect((await screen.findByText(/returns it and gets \$42\.70 back/)).textContent).toMatch(/everything they paid.*comes out of your next sale's payout/);
    first.unmount();
    show({ ...seller, request: { ...NAD, status: "returning", return_by: "2026-10-26T18:00:00Z" } });
    fireEvent.click(await screen.findByRole("button", { name: "I got it back" }));
    expect(document.querySelector('[data-confirm-sheet="refund-item-back"]')?.textContent).toMatch(/\$42\.70.*comes out of your next sale's payout/);
  });
  it("V-622: the server sends the whole refund for not_as_described and nothing else changes reason", async () => {
    const { readFileSync } = await import("node:fs");
    const sql = readFileSync("supabase/migrations/20261222200400_v622_not_as_described_full_refund.sql", "utf8").replace(/\s+/g, " ");
    expect(sql).toContain("COALESCE(r.admin_refund_reason, CASE WHEN r.reason = 'not_as_described' THEN 'not_as_described' ELSE 'refund_request_full' END)");
  });
  it("V-622: a sale already refunded for another reason keeps reading as refunded in full (reviews and sold counts compare with it)", async () => {
    const { readFileSync } = await import("node:fs");
    const sql = readFileSync("supabase/migrations/20261222200400_v622_not_as_described_full_refund.sql", "utf8").replace(/\s+/g, " ");
    expect(sql).toContain("WHERE f.order_id = p_order_id AND f.reason <> 'not_as_described')) THEN y.paid");
  });

  // Audit 1b D2-7: up to 3 photos on the refund form, uploaded on Send and sent with the request; hidden until
  // declutter_ask_refund takes them (problemPhotosWaitForServer.test.ts).
  // @mutate src/components/declutter/DeclutterRefundRequest.tsx | REFUND_FORM_PHOTOS_READY && photos.length ? await uploadProblemPhotos(v.order_id, photos) : [] | []
  it("D2-7: the refund form's photos are uploaded and sent with the request once the server takes them; hidden before", async () => {
    Object.assign(URL, { createObjectURL: () => "blob:p", revokeObjectURL: () => undefined });
    state.refundPhotos = false;
    const off = show(BASE);
    fireEvent.click(await screen.findByRole("button", { name: "Ask for a refund" }));
    expect(screen.queryByRole("group", { name: "Photos" })).toBeNull();
    off.unmount();
    state.refundPhotos = true;
    const { container } = show(BASE);
    fireEvent.click(await screen.findByRole("button", { name: "Ask for a refund" }));
    const input = container.querySelector('[data-problem-photos] input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(["x"], "a.jpg", { type: "image/jpeg" }), new File(["x"], "b.jpg", { type: "image/jpeg" })] } });
    // DEC-258: nothing is preselected, so the reason is picked first.
    fireEvent.click(screen.getByRole("radio", { name: "Not as described" }));
    fireEvent.change(screen.getByLabelText("Tell Nikki what's wrong (needed)"), { target: { value: "Cracked" } });
    fireEvent.click(screen.getByRole("button", { name: "Send to the seller" }));
    await waitFor(() => expect(state.asked).toEqual([["o1", "not_as_described", "Cracked", ["me/declutter/problem/o1/a.jpg", "me/declutter/problem/o1/b.jpg"]]]));
    expect(state.uploaded).toEqual([["o1", "a.jpg"], ["o1", "b.jpg"]]);
    state.refundPhotos = false;
  });

  it("seller: nothing is picked at the start, and Send answer waits for a choice (BUY-26)", async () => {
    show({ ...BASE, side: "seller", can_ask: false, can_report: false, request: REQ });
    await screen.findByText("Offer part of it");
    expect((screen.getByRole("button", { name: "Send answer" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByText("I'll pick it up")).toBeNull();
  });

  it("seller: never got it: no way back to pick, the sheet says the money goes now, and it goes (BUY-25)", async () => {
    show({ ...BASE, side: "seller", can_ask: false, can_report: false, request: { ...REQ, reason: "not_received" } });
    fireEvent.click(await screen.findByText("Refund in full"));
    expect(screen.queryByText("I'll pick it up")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Send answer" }));
    const sheet = await screen.findByRole("dialog");
    expect(sheet.textContent).toMatch(/\$41\.20 back to .* now, and you get no payout/);
    fireEvent.click(within(sheet).getByRole("button", { name: "Send answer" }));
    await waitFor(() => expect(state.answered).toEqual([["r1", "full", null, "", []]]));
    expect(state.accepted).toEqual([]);
  });

  it("seller: a sale with no pickup offered has only I'll pick it up (BUY-23)", async () => {
    show({ ...BASE, side: "seller", can_ask: false, can_report: false, can_drop_off: false, request: REQ });
    fireEvent.click(await screen.findByText("Refund in full"));
    expect(screen.getByText("I'll pick it up")).toBeTruthy();
    expect(screen.queryByText(/brings it back/)).toBeNull();
  });

  it("buyer: an open drop-off names the address (BUY-23)", async () => {
    show({ ...BASE, request: { ...REQ, status: "returning", return_way: "drop_off", return_day: "2030-01-02", drop_off_address: "12 Home Street, Lafayette" } });
    expect((await screen.findByText("12 Home Street, Lafayette")).closest("[data-return-drop-address]")).toBeTruthy();
  });

  it("seller: the offer starts empty, cannot be sent until it is an amount, and sends exactly that amount", async () => {
    show({ ...BASE, side: "seller", can_ask: false, can_report: false, request: REQ });
    expect(await screen.findByText(/returns it and gets \$41\.20 back once you have it/)).toBeTruthy();
    fireEvent.click(screen.getByText("Offer part of it"));
    const box = screen.getByLabelText(/How much back\?/) as HTMLInputElement;
    expect(box.value).toBe("");
    const send = screen.getByRole("button", { name: "Send answer" }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    fireEvent.change(box, { target: { value: "12.50" } });
    expect(send.disabled).toBe(false);
    await sendAnswer();
    await waitFor(() => expect(state.answered).toEqual([["r1", "part", 1250, "", []]]));
  });

  // Audit 11-10 F395 (Medium): "then gets $36.06 back" under a $37.45 payment, with nothing explaining the gap.
  it("F395: the seller's Refund in full says why the amount is less than the payment", async () => {
    show({ ...BASE, side: "seller", can_ask: false, can_report: false, request: REQ });
    // Area 06 L10 (11-18): one short line that says what the amount is.
    // @mutate src/lib/i18n/enDeclRefund.ts | back once you have it (what they paid for the item, | back once you have it. (what they paid for the item,
    const sub = await screen.findByText(/returns it and gets \$41\.20 back once you have it/);
    expect(sub.textContent).toContain("returns it and gets $41.20 back once you have it (what they paid, less the card network's small part). You get no payout.");
  });

  it("F395: with a Helpr delivery kept, the seller's Refund in full names the item price instead", async () => {
    show({ ...BASE, side: "seller", can_ask: false, can_report: false, delivery_kept_cents: 1500, request: REQ });
    const sub = await screen.findByText(/returns it and gets \$41\.20 back once you have it/);
    expect(sub.textContent).toContain("(what they paid for the item, less the card network's small part)");
  });

  it("seller: Refund in full sends no amount (the server decides it), even after typing an offer", async () => {
    show({ ...BASE, side: "seller", can_ask: false, can_report: false, request: REQ });
    fireEvent.click(await screen.findByText("Offer part of it"));
    fireEvent.change(screen.getByLabelText(/How much back\?/), { target: { value: "12.50" } });
    fireEvent.click(screen.getByText("Refund in full"));
    await sendAnswer();
    // Declutter returns (20261030071818): the full answer and the way back go in ONE call, with no amount.
    await waitFor(() => expect(state.accepted).toHaveLength(1));
    expect(state.accepted[0]).toEqual(["r1", "drop_off", expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), null]);
    expect(state.answered).toEqual([]);
  });

  it("seller: I don't agree sends no amount, even after typing an offer", async () => {
    show({ ...BASE, side: "seller", can_ask: false, can_report: false, request: REQ });
    fireEvent.click(await screen.findByText("Offer part of it"));
    fireEvent.change(screen.getByLabelText(/How much back\?/), { target: { value: "12.50" } });
    fireEvent.click(screen.getByText("I don't agree"));
    await sendAnswer();
    await waitFor(() => expect(state.answered).toEqual([["r1", "decline", null, "", []]]));
    expect(state.accepted).toEqual([]);
  });

  it("seller: Refund in full with I'll pick it up sends the time, and needs one first", async () => {
    show({ ...BASE, side: "seller", can_ask: false, can_report: false, request: REQ });
    fireEvent.click(await screen.findByText("Refund in full"));
    fireEvent.click(await screen.findByText("I'll pick it up"));
    expect(screen.getByRole("button", { name: "Send answer" })).toBeDisabled();
    // DEC-272: the time must be within the next 7 days, so the picked time is two days from now.
    const d = new Date(Date.now() + 2 * 86_400_000);
    const local = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}T15:00`;
    fireEvent.change(screen.getByLabelText(/When will you come\?/), { target: { value: local } });
    await sendAnswer();
    await waitFor(() => expect(state.accepted).toEqual([["r1", "collect", null, new Date(local).toISOString()]]));
  });

  // Audit BUY-32: "Bring the item back to The seller's pickup address".
  // @mutate src/components/declutter/DeclutterRefundRequest.tsx | <DeclutterReturnBuyer v={v} who={who} /> | <DeclutterReturnBuyer v={v} who={who.toUpperCase()} />
  // @mutate src/components/declutter/DeclutterRefundRequest.tsx | <DeclutterReturnSellerInfo v={v} who={who} /> | <DeclutterReturnSellerInfo v={v} who={who.toUpperCase()} />
  // @mutate src/components/declutter/DeclutterRefundReturn.tsx | t("drt.willCome", { who: cap(who) }) | t("drt.willCome", { who })
  // @mutate src/components/declutter/DeclutterRefundReturn.tsx | t("drt.sellerBrings", { who: cap(who) }) | t("drt.sellerBrings", { who })
  describe("BUY-32: the other person's name is capitalised only at the start of a sentence", () => {
    const back = { status: "returning" as const, return_by: "2026-10-26T18:00:00Z" };
    it("buyer, a drop-off: mid-sentence stays lower case", async () => {
      const { container } = show({ ...BASE, can_ask: false, request: { ...REQ, ...back, return_way: "drop_off" } }, "the seller");
      await screen.findByRole("button", { name: "Take your drop-off photo" });
      expect(container.querySelector("[data-return-drop-off] p")?.textContent).toMatch(/^Bring the item back to the seller's pickup address/);
    });
    it("buyer, a collect: a sentence's first word is capitalised", async () => {
      show({ ...BASE, can_ask: false, request: { ...REQ, ...back, return_way: "collect" } }, "the seller");
      expect(await screen.findByText(/^The seller will come for it/)).toBeTruthy();
    });
    it("seller, a collect with no address yet: mid-sentence stays lower case", async () => {
      show({ ...BASE, side: "seller", can_ask: false, can_report: false, request: { ...REQ, ...back, return_way: "collect" } }, "the buyer");
      expect(await screen.findByText("Waiting for the buyer to add the address.")).toBeTruthy();
    });
    it("seller, a drop-off: a sentence's first word is capitalised", async () => {
      const { container } = show({ ...BASE, side: "seller", can_ask: false, can_report: false, request: { ...REQ, ...back, return_way: "drop_off" } }, "the buyer");
      await screen.findByRole("button", { name: "I got it back" });
      expect(container.querySelector("[data-return-drop-off]")?.textContent).toMatch(/^The buyer brings it to your pickup address/);
    });
  });

  it("seller: a collect shows the buyer's address with directions while it is coming back", async () => {
    show({ ...BASE, side: "seller", can_ask: false, can_report: false,
      request: { ...REQ, status: "returning", return_by: "2026-10-26T18:00:00Z", return_way: "collect", return_at: "2026-10-25T20:00:00Z",
        return_address: "77 Return Rd", return_lat: 30.46, return_lng: -91.16 } });
    expect(await screen.findByText("77 Return Rd")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Directions" }).getAttribute("href")).toMatch(/^https:\/\/maps\.apple\.com\/\?ll=30\.46,-91\.16/);
  });

  it("buyer: takes the seller's offer", async () => {
    show({ ...BASE, can_ask: false, request: { ...REQ, status: "offered", offer_cents: 1250, offer_answer_by: "2026-10-25T18:00:00Z" } });
    fireEvent.click(await screen.findByRole("button", { name: "Take $12.50" }));
    // BUY-10: it asks first.
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Take $12.50" }));
    await waitFor(() => expect(state.offers).toEqual([["r1", true]]));
  });

  // Audit 12-1 #143: the seller's declined card speaks as "we".
  // @mutate src/lib/i18n/enDeclRefund.ts | {who} can still ask us to decide until | {who} can still ask Louisiana Helpr to decide until
  it("seller: after saying no, the card says the buyer can still ask us to decide (audit 12-1 #143)", async () => {
    show({ ...BASE, side: "seller", can_ask: false, can_report: false, request: { ...REQ, status: "declined", declined_at: "2026-10-23T19:00:00Z", report_until: "2026-10-24T19:00:00Z" } });
    expect(await screen.findByText(/^You said no to the refund\. Nikki can still ask us to decide until .+\. Your payout waits until then\.$/)).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/can still ask Louisiana Helpr to decide/);
  });

  it("buyer: Ask us to decide shows only after the seller says no, while the server allows it", async () => {
    const { unmount } = show({ ...BASE, can_ask: false, request: { ...REQ, status: "declined", declined_at: "2026-10-23T19:00:00Z", report_until: "2026-10-24T19:00:00Z" } });
    expect(await screen.findByRole("button", { name: "Ask us to decide" })).toBeTruthy();
    // Owner 11-11 F382 / DEC-250: the buyer is told they can ask us to decide (no refund on its own).
    expect(screen.getByText(/Think something's still wrong\? Ask us to decide by .+\./)).toBeTruthy();
    unmount();
    show({ ...BASE, can_ask: false, can_report: false, request: { ...REQ, status: "declined", declined_at: "2026-10-23T19:00:00Z", report_until: null } });
    expect(await screen.findByText(/Nikki said no to a refund\./)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Ask us to decide" })).toBeNull();
  });

  // #3558 answer 2 (owner 2026-10-23): a full refund waits for the item; only the seller's "I got it back" sends it.
  // Money review 2026-10-27: the tap asks once before the irreversible refund.
  // @mutate src/components/declutter/DeclutterRefundRequest.tsx |         <Button type="button" variant="primary" size="sm" disabled={back.isPending} onClick={() => setConfirmBack(true)}>{t("drf.gotBack")}</Button> |
  // @mutate src/components/declutter/DeclutterRefundRequest.tsx |           onConfirm={() => back.mutate(undefined, { onSettled: () => setConfirmBack(false) })} |           onConfirm={() => setConfirmBack(false)}
  it("seller: a full refund agreed waits for the item; I got it back asks once, then sends it", async () => {
    show({ ...BASE, side: "seller", can_ask: false, can_report: false, request: { ...REQ, status: "returning", return_by: "2026-10-26T18:00:00Z" } });
    fireEvent.click(await screen.findByRole("button", { name: "I got it back" }));
    // Nothing is sent by the first tap: it only opens the confirm.
    expect(state.returned).toEqual([]);
    // #59: Declutter's one confirm style, the in-app sheet.
    expect(document.querySelector('[data-confirm-sheet="refund-item-back"]')).toHaveTextContent("It can't be undone.");
    fireEvent.click(await screen.findByRole("button", { name: "Yes, send the refund" }));
    await waitFor(() => expect(state.returned).toEqual([["r1", null]]));
  });

  it("AUD31-37: on a Helpr-delivery order (the delivery stays paid) the form never says the refund is all you paid", async () => {
    show({ ...BASE, delivery_kept_cents: 1500 });
    fireEvent.click(await screen.findByRole("button", { name: "Ask for a refund" }));
    fireEvent.click(screen.getByRole("radio", { name: "Damaged" }));
    expect(screen.getByText(/the delivery stays paid: the Helpr made the trip/)).toBeTruthy();
    const why = document.querySelector("[data-full-refund-why]")!;
    expect(why.textContent).toBe("That's what you paid for the item, less the small part the card network kept for the payment, which it doesn't give back.");
    expect(why.textContent).not.toMatch(/\$|\d|fee/i);
  });

  it("AUD31-37: the item going back on a Helpr-delivery order says the same", async () => {
    show({ ...BASE, delivery_kept_cents: 1500, can_ask: false, request: { ...REQ, status: "returning", return_by: "2026-10-26T18:00:00Z" } });
    await screen.findByText(/Your refund is sent as soon as Nikki confirms they have it\./);
    expect(document.querySelector("[data-full-refund-why]")?.textContent).toMatch(/^That's what you paid for the item, less the small part/);
  });

  it("buyer: while the item goes back, the refund is promised on the seller's confirmation, with no button to press", async () => {
    show({ ...BASE, can_ask: false, request: { ...REQ, status: "returning", return_by: "2026-10-26T18:00:00Z" } });
    expect(await screen.findByText(/Give the item back; message Nikki from your order\. Your refund is sent as soon as Nikki confirms they have it\./)).toBeTruthy();
    expect(document.querySelector("[data-full-refund-why]")?.textContent).toMatch(/^That's all you paid, less the small part the card network kept/);
    expect(screen.queryByRole("button", { name: "I got it back" })).toBeNull();
  });

  it("D2-5: a request Louisiana Helpr decided says who decided, on both sides", async () => {
    const decidedFor = { ...REQ, status: "declined" as const, declined_at: "2026-10-24T19:00:00Z", admin_decided: true };
    let u = show({ ...BASE, can_ask: false, can_report: false, request: decidedFor });
    expect(await screen.findByText("Louisiana Helpr decided: Nikki keeps the payment, and the sale is final.")).toBeTruthy();
    expect(screen.queryByText(/said no/)).toBeNull();
    expect(screen.queryByText(/is looking/)).toBeNull();
    u.unmount();
    u = show({ ...BASE, side: "seller", can_ask: false, can_report: false, request: decidedFor });
    expect(await screen.findByText("Louisiana Helpr decided: you keep the payment, and the sale is final.")).toBeTruthy();
    expect(screen.queryByText(/You said no/)).toBeNull();
    u.unmount();
    const refunded = { ...REQ, status: "agreed" as const, refund_cents: 1330, refund_status: "pending" as const, admin_decided: true };
    u = show({ ...BASE, can_ask: false, can_report: false, request: refunded });
    // DEC-251: the buyer is "you", and a pending refund is "on its way", never "the buyer" or a promise of "your card".
    expect((await screen.findByText(/We decided to refund you\./)).textContent).toBe("We decided to refund you. $13.30 is on its way back to you.");
    u.unmount();
    show({ ...BASE, side: "seller", can_ask: false, can_report: false, request: refunded });
    // DEC-251: still pending, so the seller reads "is getting", not "got".
    expect((await screen.findByText(/We decided to refund the buyer\./)).textContent).toBe("We decided to refund the buyer. The buyer is getting $13.30 back.");
  });
});

// A3-20 (audit 11-01): the refund panel used its own sentences; now the shared NextStep line on both sides, deadline
// after the dot. A3-79: the buyer returning an item is told to bring it back and by when (return_deadline).
// @mutate src/components/declutter/DeclutterRefundRequest.tsx | <NextStep value={{ who: "you", text: t("drf.answerStep"), by: at(r.answer_by) }} /> | {null}
// @mutate src/components/declutter/DeclutterRefundRequest.tsx | <NextStep value={{ who: "them", text: t("drf.waitingAnswer", { who }), by: at(r.answer_by) }} /> | {null}
// @mutate src/components/declutter/DeclutterRefundRequest.tsx | <NextStep value={{ who: "you", text: t("drf.offerStep"), by: r.offer_answer_by ? at(r.offer_answer_by) : null }} /> | {null}
// @mutate src/components/declutter/DeclutterRefundRequest.tsx |           <NextStep value={returnStep(r, who)} /> | {null}
// @mutate src/components/declutter/DeclutterRefundRequest.tsx |   if (r.return_way === "drop_off" && r.return_dropped_off_at) return | if (false) return
// A3-22 (audit 11-01): the seller's side of a return in the shared line too.
// @mutate src/components/declutter/DeclutterRefundRequest.tsx |         <NextStep value={sellerReturnStep(r, who)} /> |
// @mutate src/components/declutter/DeclutterRefundRequest.tsx |   if (r.return_dropped_off_at && r.return_way === "drop_off") return | if (false) return
describe("the refund panel says the next step in the shared line (A3-20, A3-79)", () => {
  // Audit 11-10 F367: the deadline has its date, in Central time (orderWhen).
  const atWords = (iso: string) => new Date(iso).toLocaleString("en-US", { timeZone: "America/Chicago", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const line = async (who: "you" | "them") => {
    await waitFor(() => expect(document.querySelector(`[data-next-step="${who}"]`)).not.toBeNull());
    return document.querySelector(`[data-next-step="${who}"]`)!.textContent;
  };

  it("seller: Next: answer the refund request · by the deadline", async () => {
    show({ ...BASE, side: "seller", can_ask: false, can_report: false, request: REQ });
    expect(await line("you")).toBe(`Next: answer the refund request · ${atWords(REQ.answer_by)}`);
    expect(screen.queryByText(/^Answer by/)).toBeNull();
  });

  it("buyer: waiting on the seller · by the deadline", async () => {
    show({ ...BASE, can_ask: false, request: REQ });
    expect(await line("them")).toBe(`Waiting on Nikki to answer your refund request · ${atWords(REQ.answer_by)}`);
    expect(screen.queryByText(/answers by/)).toBeNull();
  });

  it("buyer, on an offer: take it or ask Louisiana Helpr · by the offer's deadline", async () => {
    const by = "2026-10-25T18:00:00Z";
    show({ ...BASE, can_ask: false, request: { ...REQ, status: "offered", offer_cents: 1500, offered_at: "2026-10-24T12:00:00Z", offer_answer_by: by } as never });
    expect(await line("you")).toBe(`Next: take the offer or ask Louisiana Helpr to decide · ${atWords(by)}`);
  });

  it("buyer returning the item: bring it back by the deadline, then waiting on the seller", async () => {
    const by = "2026-10-27T22:00:00Z";
    const ret = { ...REQ, status: "returning" as const, return_by: by, return_deadline: by, return_way: "drop_off" as const, return_day: "2026-10-25" };
    const first = show({ ...BASE, can_ask: false, request: ret as never });
    expect(await line("you")).toBe(`Next: bring the item back · ${atWords(by)}`);
    first.unmount();
    show({ ...BASE, can_ask: false, request: { ...ret, return_dropped_off_at: "2026-10-26T15:00:00Z" } as never });
    expect(await line("them")).toBe(`Waiting on Nikki to confirm they have it · ${atWords(by)}`);
  });

  it("A3-22 seller during a return: waiting on the buyer by the deadline, then Next: tap I got it back", async () => {
    const by = "2026-10-27T22:00:00Z";
    const ret = { ...REQ, status: "returning" as const, return_by: by, return_deadline: by, return_way: "drop_off" as const, return_day: "2026-10-25" };
    const first = show({ ...BASE, side: "seller", can_ask: false, can_report: false, request: ret as never });
    expect(await line("them")).toMatch(new RegExp(`^Waiting on \\S+ to return it · ${atWords(by)}$`));
    first.unmount();
    show({ ...BASE, side: "seller", can_ask: false, can_report: false, request: { ...ret, return_dropped_off_at: "2026-10-26T15:00:00Z" } as never });
    expect(await line("you")).toBe("Next: tap I got it back");
  });

  it("A3-74: the seller's optional words go with a no, and with a part offer; Refund in full shows no Why box", async () => {
    show({ ...BASE, side: "seller", can_ask: false, can_report: false, request: REQ });
    fireEvent.click(await screen.findByText("Refund in full"));
    expect(screen.queryByLabelText("Why? (optional)")).toBeNull();
    fireEvent.click(screen.getByText("I don't agree"));
    fireEvent.change(screen.getByLabelText("Why? (optional)"), { target: { value: "It worked at pickup." } });
    await sendAnswer();
    await waitFor(() => expect(state.answered).toEqual([["r1", "decline", null, "It worked at pickup.", []]]));
  });

  it("A3-74: the buyer reads the seller's words on a no and on an offer", async () => {
    const said = { seller_note: "It worked at pickup.", seller_photo_paths: [] };
    const first = show({ ...BASE, can_ask: false, request: { ...REQ, status: "declined", declined_at: "2026-10-23T19:00:00Z", report_until: "2026-10-24T19:00:00Z", ...said } });
    expect(await screen.findByText(/Nikki says: .It worked at pickup../)).toBeInTheDocument();
    first.unmount();
    show({ ...BASE, can_ask: false, request: { ...REQ, status: "offered", offer_cents: 500, offer_answer_by: "2026-10-24T19:00:00Z", ...said } });
    expect(await screen.findByText(/Nikki says: .It worked at pickup../)).toBeInTheDocument();
  });

  it("A3-74: at Louisiana Helpr, both sides read when it usually decides", async () => {
    // Audit 11-30 #34: "we", and a day still ahead (a past one says it is taking longer: decideBy.test.ts).
    const toAdmin = { ...REQ, status: "to_admin" as const, decide_by: "2099-11-05T03:00:00Z" };
    const first = show({ ...BASE, can_ask: false, request: toAdmin });
    expect(await screen.findByText(/^We're looking at your refund request\. We decide and tell you both\. We usually decide within 2 days \(by \w{3} 11\/4, 9 PM\)\.$/)).toBeInTheDocument();
    first.unmount();
    show({ ...BASE, side: "seller", can_ask: false, can_report: false, request: toAdmin });
    expect(await screen.findByText(/^We're looking at this refund request\. Your payout waits until we decide\. We usually decide within 2 days \(by \w{3} 11\/4, 9 PM\)\.$/)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/Louisiana Helpr (is looking|usually decides)/);
  });

  /**
   * DBU-10: our team decided the refund and the item is on its way back. The card said "Ann agreed to refund you" and that we
   * decide at the deadline; the refund goes out by itself then, and a decision against the buyer keeps the service fee.
   * @mutate src/components/declutter/DeclutterRefundRequest.tsx | {r.admin_decided ? t("drf.weDecidedYou" | {false ? t("drf.weDecidedYou"
   * @mutate src/components/declutter/DeclutterRefundRequest.tsx | v.request?.return_refund_cents ?? v.full_refund_cents | v.full_refund_cents
   */
  it.each(["buyer", "seller"] as const)("DBU-10: a refund we decided is ours, with the amount that is sent and when (%s)", async (side) => {
    show({ ...BASE, side, can_ask: false, full_refund_cents: 4120, request: { ...REQ, status: "returning", return_by: "2026-10-26T18:00:00Z", admin_decided: true, return_refund_cents: 4000, return_keeps_fee: true } });
    expect(await screen.findByText(side === "buyer" ? /We decided to refund you \$40\./ : /We decided to refund the buyer \$40\./)).toBeInTheDocument();
    expect(screen.getByText(/If nobody confirms it's back by Mon, Oct 26, 1:00 PM, the refund is sent then anyway\./)).toBeInTheDocument();
    const text = document.body.textContent ?? "";
    expect(text).not.toMatch(/agreed to|41\.20|Helpr decides|or we decide/);
    if (side === "buyer") expect(text).toContain("That's what you paid, less the service fee.");
  });

  it.each([{ delivery_kept_cents: 800 }, { return_keeps_delivery: true }])("DBU-10: a delivery already made is left out too, and the line says so (%o)", async (kept) => {
    const { delivery_kept_cents = 0, return_keeps_delivery } = kept as { delivery_kept_cents?: number; return_keeps_delivery?: boolean };
    show({ ...BASE, delivery_kept_cents, can_ask: false, full_refund_cents: 4120, request: { ...REQ, status: "returning", return_by: "2026-10-26T18:00:00Z", admin_decided: true, return_refund_cents: 4000, return_keeps_fee: true, return_keeps_delivery } });
    expect(await screen.findByText("That's what you paid for the item, less the service fee. The delivery was already made, so it isn't refunded.")).toBeInTheDocument();
  });
});
