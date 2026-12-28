/**
 * Audit 1028 D1-1: editing a live listing (owner 2026-10-29, "REVIEW ONLY BIG CHANGES"). The screen sends every
 * field and the tax tick; the server (declutter_edit_listing, PGlite T11 in declutterHandoverChoices.pglite.mjs)
 * decides what is big. The screen says beforehand which rule applies, and never saves without the tax box.
 *
 * Audit DC-8 (Q2476): the photos of a live listing can be changed here with the sell form's own photo grid, held on
 * the device until Save; new photos go up before removed ones come off; a photo change gets the automatic re-check
 * and the screen says so first. The fields use the sell form's editors (chips), not native selects. Backend proof:
 * src/test/pglite/declutterLivePhotos.pglite.mjs (migration 20261030061927).
 *
 * @mutate src/components/declutter/DeclutterEditListing.tsx |   const ready = !mustTick && | const ready =
 * @mutate src/components/declutter/DeclutterEditListing.tsx |   const big = title.trim() !== item.title \|\| description.trim() !== item.description \|\| category !== item.category \|\| photosChanged; |   const big = false;
 * @mutate src/components/declutter/DeclutterEditListing.tsx |  category !== item.category \|\| photosChanged; |  category !== item.category;
 * @mutate src/components/declutter/DeclutterEditListing.tsx |       for (const f of held) { const id = await | for (const id of removed) await removePhoto(id);\n      for (const f of held) { const id = await
 * @mutate src/components/declutter/DeclutterEditListing.tsx |       if (status === "live" && !photosChanged) return "saved"; |       if (status === "live") return "saved";
 * @mutate src/components/declutter/DeclutterEditListing.tsx |  && photoTotal >= DECLUTTER_MIN_PHOTOS && | &&
 * @mutate src/components/declutter/DeclutterEditListing.tsx |           onRemoveUploaded={(id) => setRemoved((r) => [...r, id])} |           onRemoveUploaded={() => {}}
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const calls: string[] = [];
const editListing = vi.fn(async (..._a: unknown[]) => { calls.push("edit"); return "live"; });
const photoRows = { value: [{ id: "p1", item_id: "i1", storage_path: "u1/declutter/i1/a.jpg", position: 0 }] as { id: string; item_id: string; storage_path: string; position: number }[] };
// TICK-1: a seller who never confirmed the statements, so the box is asked (once: src/test/fixQueue1203/tick-1.test.tsx).
vi.mock("@/lib/declutter/sellerAttested", () => ({ sellerAttestedKey: (u?: string) => ["declutter", "seller-attested", u], fetchSellerAttested: async () => false }));
// The porch places reads (D-NEW14; proved in porchPlacesUi.test.tsx): none saved.
vi.mock("@/lib/declutter/porchPlaces", async (orig) => ({ ...(await orig<object>()), fetchMyPorchPlaces: async () => [], fetchSellerPorchPlaces: async () => [], fetchOrderPorchPlace: async () => null }));
vi.mock("@/lib/declutter/api", async (orig) => ({
  ...(await orig<object>()),
  editListing: (...a: unknown[]) => editListing(...a),
  fetchItemHandovers: async () => ["porch"],
  // The seller's usual pickup times (b9 place times reads them on the edit form): none saved.
  fetchMyPickupWindows: async () => [],
  fetchPhotos: async () => photoRows.value,
  setPhotoOrder: async (_id: string, ids: string[]) => { calls.push(`order:${ids.join(",")}`); },
  addPhotoSteadily: async (_u: string, id: string, f: File) => { if (f.name === "bad.jpg") throw new Error("upload_failed"); calls.push(`add:${id}:${f.name}`); return "new"; },
  removePhoto: async (id: string) => { calls.push(`remove:${id}`); },
  requestAiCheckWithRetry: async (id: string) => { calls.push(`check:${id}`); return { checked: true, flagged: false }; },
  fetchItem: async () => ({ status: "live" }),
}));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: {}, isLoading: false }) }));
// The porch-day chips read the seller's own setting; they have their own test (sellPorchDays.test.tsx).
vi.mock("./SellPorchDays", () => ({ SellPorchDays: () => null }));

import { DeclutterEditListing, EDIT_RULE, EDIT_SAVED } from "./DeclutterEditListing";
import { TAX_TICK_LABEL } from "./TaxStatements";
import { toast } from "sonner";
import { enListingParts } from "@/lib/i18n/enListingParts";
import { esListingParts } from "@/lib/i18n/esListingParts";
import { enSellSummary } from "@/lib/i18n/enSellSummary";
import { esDeclPanels } from "@/lib/i18n/esDeclPanels";

const ITEM = {
  id: "i1", seller_id: "u1", status: "live", title: "Oak rocking chair", description: "Solid.", category: "furniture",
  condition_stars: 4, delivery_size: "large", price_cents: 4000, current_price_cents: 4000, area_label: "Mid-City",
  area_lat: 30.45, area_lng: -91.15, created_at: "2026-10-20", live_at: "2026-10-20", porch_ok: true,
} as const;

function open() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const onDone = vi.fn();
  render(<QueryClientProvider client={qc}><DeclutterEditListing item={ITEM as never} onDone={onDone} /></QueryClientProvider>);
  return onDone;
}
const review = () => document.querySelector("[data-edit-review]")?.getAttribute("data-edit-review");
const jpg = (name: string) => new File(["x"], name, { type: "image/jpeg" });

beforeEach(() => {
  calls.length = 0;
  editListing.mockClear();
  photoRows.value = [{ id: "p1", item_id: "i1", storage_path: "u1/declutter/i1/a.jpg", position: 0 }];
  let n = 0;
  URL.createObjectURL = vi.fn(() => `blob:preview-${++n}`);
  URL.revokeObjectURL = vi.fn();
});

describe("D1-1: edit a live listing", () => {
  it("a small change says it saves at once, and nothing saves until the tax box is ticked", async () => {
    const onDone = open();
    await screen.findByAltText("Photo 1");
    expect(screen.queryByText("To change photos, take it down and relist.")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Like new" }));
    expect(review()).toBe("no");
    expect(screen.getByText(EDIT_RULE.instant)).toBeInTheDocument();
    const save = screen.getByRole("button", { name: "Save changes" });
    // Audit 11-20 night #2: Save stays tappable; without the tax box a tap saves nothing and says what is missing.
    expect(save).toBeEnabled();
    expect(screen.queryByText("Tick the box about this item before you save.")).toBeNull();
    fireEvent.click(save);
    expect(await screen.findByText("Tick the box about this item before you save.")).toBeInTheDocument();
    expect(editListing).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("checkbox", { name: TAX_TICK_LABEL }));
    expect(screen.queryByText("Tick the box about this item before you save.")).toBeNull();
    fireEvent.click(save);
    await waitFor(() => expect(editListing).toHaveBeenCalledWith("i1", expect.objectContaining({ conditionStars: 5, title: "Oak rocking chair", handovers: ["porch"] })));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    // Nothing big: no photo calls and no re-check.
    expect(calls).toEqual(["edit"]);
  });

  it("a new title, description or category says it gets the automatic check", async () => {
    open();
    await screen.findByAltText("Photo 1");
    for (const [label, field, value] of [["Title", "title", "Oak rocker"], ["Details", "description", "Solid oak."]] as const) {
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
      expect(review()).toBe("yes");
      fireEvent.change(screen.getByLabelText(label), { target: { value: ITEM[field] } });
      expect(review()).toBe("no");
    }
    fireEvent.click(screen.getByRole("button", { name: /^Home/ }));
    fireEvent.click(screen.getByRole("button", { name: /Home decor/ }));
    expect(review()).toBe("yes");
    fireEvent.click(screen.getByRole("button", { name: /Furniture/ }));
    expect(review()).toBe("no");
  });

  it("uses the sell form's editors: chips for condition and size, no native selects (DC-8)", async () => {
    open();
    await screen.findByAltText("Photo 1");
    expect(document.querySelector("[data-edit-listing] select")).toBeNull();
    for (const g of ["Condition", "Size"]) expect(screen.getByRole("radiogroup", { name: g })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Lightly used" })).toHaveAttribute("aria-checked", "true");
  });
});

/**
 * DSE-01: the photo box is emptied right after a pick, and a browser's file list empties with it. Edit listing read the
 * list later, inside its state update, so picks were dropped with no message. This box behaves as a real one does.
 * @mutate src/components/declutter/DeclutterSellPhotos.tsx |         const picked = Array.from(e.target.files ?? []);\n        e.target.value = ""; |         e.target.value = "";\n        const picked = Array.from(e.target.files ?? []);
 * @mutate src/components/declutter/DeclutterSellPhotos.tsx |         if (fits.length < picked.length) toast.error( | if (false) toast.error(
 * @mutate src/components/declutter/DeclutterEditListing.tsx |  setHeld((h) => h.filter((x) => x !== f)); }\n | }\n
 */
describe("DSE-01: no picked photo is lost without a word", () => {
  function realBox() {
    const box = document.getElementById("sell-files") as HTMLInputElement;
    let live: File[] = [];
    Object.defineProperty(box, "files", { configurable: true, get: () => live });
    Object.defineProperty(box, "value", { configurable: true, get: () => "", set: () => { live.length = 0; } });
    return (...names: string[]) => { live = names.map(jpg); fireEvent.change(box); };
  }

  it("four picks in a row all land", async () => {
    open();
    await screen.findByAltText("Photo 1");
    const pick = realBox();
    for (const n of ["b.jpg", "c.jpg", "d.jpg", "e.jpg"]) pick(n);
    expect(await screen.findByAltText("Photo 5")).toBeInTheDocument();
  });

  it("photos over the limit are said, never just left out", async () => {
    open();
    await screen.findByAltText("Photo 1");
    realBox()(...Array.from({ length: 13 }, (_, i) => `p${i}.jpg`));
    expect(await screen.findByAltText("Photo 12")).toBeInTheDocument();
    expect(toast.error).toHaveBeenCalledWith("A listing can have up to 12 photos. 2 of yours didn't fit and weren't added.");
  });

  it("Save again after a photo failed never adds the ones that went up a second time", async () => {
    open();
    await screen.findByAltText("Photo 1");
    fireEvent.change(document.getElementById("sell-files")!, { target: { files: [jpg("b.jpg"), jpg("bad.jpg")] } });
    fireEvent.click(screen.getByRole("checkbox", { name: TAX_TICK_LABEL }));
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(calls).toContain("add:i1:b.jpg"));
    await waitFor(() => expect(screen.getByRole("button", { name: "Save changes" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(editListing).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByRole("button", { name: "Save changes" })).toBeEnabled());
    expect(calls.filter((c) => c === "add:i1:b.jpg")).toHaveLength(1);
  });
});

/**
 * DSE-09: a seller could not pick the cover of a listing that is up; new photos always went last.
 * @mutate src/components/declutter/DeclutterEditListing.tsx |       if (reordered) { |       if (false) {
 * @mutate src/components/declutter/DeclutterEditListing.tsx | if (f === coverFile) { coverPhotoId = id; setCoverId(id); setCoverFile(null); } | void id;
 * @mutate src/components/declutter/DeclutterEditListing.tsx | return id === coverId ? -1 : i < 0 | return i < 0
 */
describe("DSE-09: the cover and the order of a live listing's photos", () => {
  const two = () => { photoRows.value = ["p1", "p2"].map((id, i) => ({ id, item_id: "i1", storage_path: `u1/declutter/i1/${id}.jpg`, position: i })); };
  const save = () => { fireEvent.click(screen.getByRole("checkbox", { name: TAX_TICK_LABEL })); fireEvent.click(screen.getByRole("button", { name: "Save changes" })); };

  it("a saved photo made the cover is saved with no re-check", async () => {
    two();
    const onDone = open();
    await screen.findByAltText("Photo 2");
    fireEvent.click(document.querySelector("[data-uploaded-cover]")!);
    expect(review()).toBe("no");
    save();
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(calls).toEqual(["edit", "order:p2,p1"]);
  });

  it("a new photo made the cover goes up, then goes first", async () => {
    two();
    const onDone = open();
    await screen.findByAltText("Photo 2");
    fireEvent.change(document.getElementById("sell-files")!, { target: { files: [jpg("b.jpg")] } });
    await screen.findByAltText("Photo 3");
    fireEvent.click(document.querySelector("[data-held-photo] [data-make-cover]")!);
    expect(document.querySelectorAll("[data-cover-chip]")).toHaveLength(1);
    expect(document.querySelector("[data-held-photo] [data-cover-chip]")).not.toBeNull();
    photoRows.value = [...photoRows.value, { id: "new", item_id: "i1", storage_path: "u1/declutter/i1/b.jpg", position: 2 }];
    save();
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(calls).toEqual(["edit", "add:i1:b.jpg", "order:new,p1,p2", "check:i1"]);
  });

  it("the new cover went up and the photo after it failed: it still shows first, and Save again puts it first", async () => {
    two();
    const onDone = open();
    await screen.findByAltText("Photo 2");
    fireEvent.change(document.getElementById("sell-files")!, { target: { files: [jpg("b.jpg"), jpg("bad.jpg")] } });
    await screen.findByAltText("Photo 4");
    fireEvent.click(document.querySelector("[data-held-photo] [data-make-cover]")!);
    photoRows.value = [...photoRows.value, { id: "new", item_id: "i1", storage_path: "u1/declutter/i1/b.jpg", position: 2 }];
    save();
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    await waitFor(() => expect(document.querySelector("[data-sell-photos] img")?.getAttribute("src")).toContain("b.jpg"));
    fireEvent.click(document.querySelector<HTMLElement>("[data-held-photo] button[aria-label^='Remove']")!); // the one that won't go up
    await waitFor(() => expect(screen.getByRole("button", { name: "Save changes" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(calls.filter((c) => c.startsWith("order:"))).toEqual(["order:new,p1,p2"]);
  });
});

describe("DC-8: a live listing's photos", () => {
  it("a new photo waits until Save, says it gets the check, goes up after the words, then the check runs", async () => {
    const onDone = open();
    await screen.findByAltText("Photo 1");
    fireEvent.change(document.getElementById("sell-files")!, { target: { files: [jpg("b.jpg")] } });
    expect(await screen.findByAltText("Photo 2")).toBeInTheDocument();
    expect(calls).toEqual([]); // nothing uploaded before Save
    expect(review()).toBe("yes");
    expect(screen.getByText(EDIT_RULE.checked)).toBeInTheDocument();
    expect(EDIT_RULE.checked).toMatch(/photo/);
    fireEvent.click(screen.getByRole("checkbox", { name: TAX_TICK_LABEL }));
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(calls).toEqual(["edit", "add:i1:b.jpg", "check:i1"]);
    expect(toast).toHaveBeenCalledWith(EDIT_SAVED.live_again);
  });

  // Audit 11-20 night #1: a failed photo skipped the automatic check and gave only a generic error.
  // @mutate src/components/declutter/DeclutterEditListing.tsx | await requestAiCheckWithRetry(item.id, { tries: 2 }).catch( | await Promise.resolve().catch(
  it("a photo that fails after a big word change: the check is still asked for, and the toast says the words saved", async () => {
    editListing.mockImplementationOnce(async () => { calls.push("edit"); return "pending_review"; });
    const onDone = open();
    await screen.findByAltText("Photo 1");
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Oak rocking chair, refinished" } });
    fireEvent.change(document.getElementById("sell-files")!, { target: { files: [jpg("bad.jpg")] } });
    fireEvent.click(screen.getByRole("checkbox", { name: TAX_TICK_LABEL }));
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Your words were saved, but a photo change didn’t go through. Open Edit and try the photo again."));
    expect(calls).toEqual(["edit", "check:i1"]);
    expect(onDone).not.toHaveBeenCalled();
  });

  it("swapping the only photo: the new one goes up BEFORE the old one comes off", async () => {
    open();
    await screen.findByAltText("Photo 1");
    fireEvent.click(screen.getByRole("button", { name: "Remove photo 1" }));
    expect(screen.queryByAltText("Photo 1")).toBeNull();
    // With no photo left it will not save, and says why.
    expect(screen.getByText("Keep at least 1 photo.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox", { name: TAX_TICK_LABEL }));
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await new Promise((r) => setTimeout(r, 20));
    expect(editListing).not.toHaveBeenCalled();
    fireEvent.change(document.getElementById("sell-files")!, { target: { files: [jpg("new.jpg")] } });
    await screen.findByAltText("Photo 1");
    expect(screen.queryByText("Keep at least 1 photo.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(calls).toEqual(["edit", "add:i1:new.jpg", "remove:p1", "check:i1"]));
  });

  it("removing one of two photos removes it on Save and runs the check", async () => {
    photoRows.value = [...photoRows.value, { id: "p2", item_id: "i1", storage_path: "u1/declutter/i1/b.jpg", position: 1 }];
    open();
    await screen.findByAltText("Photo 2");
    fireEvent.click(screen.getByRole("button", { name: "Remove photo 2" }));
    expect(review()).toBe("yes");
    fireEvent.click(screen.getByRole("checkbox", { name: TAX_TICK_LABEL }));
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(calls).toEqual(["edit", "remove:p2", "check:i1"]));
  });
});

/**
 * Audit 1122 #54: the Edit listing sheet worked differently from the sell form: about 35 category chips in a wall over
 * two screens (the sell form has the drill-down), the field was "Description" here and "Details" there, and the rule
 * line said some fields "save at once" while every field waits for Save. CLASS CHECK: the edit sheet and the sell form
 * use the same category picker and the same field name, and no line says anything saves before Save.
 * @mutate src/components/declutter/DeclutterEditListing.tsx |       <CategoryDrillDown label={t("lp.ed.category")} groups={CATEGORY_GROUPS} suggestBelow={suggestOn} value={category} onChange={setCategory} /> |       <ChipGroup label={t("lp.ed.category")} options={[]} groups={CATEGORY_GROUPS} suggestBelow={suggestOn} value={category} onChange={setCategory} />
 */
describe("#54: the Edit listing sheet works like the sell form", () => {
  it("the category is the sell form's drill-down, already showing the chosen one, not a wall of chips", async () => {
    open();
    await screen.findByAltText("Photo 1");
    const sheet = document.querySelector<HTMLElement>("[data-edit-listing]")!;
    expect(sheet.querySelector("[data-category-drilldown]")).not.toBeNull();
    expect(screen.queryByRole("radiogroup", { name: "Category" })).toBeNull();
    expect(screen.getByRole("group", { name: "Category" })).toBeInTheDocument();
    // The heading row names the chosen category, as on the sell form.
    expect(screen.getByRole("button", { name: /Furniture/ })).toBeInTheDocument();
    // Fewer than 10 rows to start (the five headings), not ~35 chips (2026-11-22).
    expect(sheet.querySelectorAll("[data-category-drilldown] [data-category-heading]").length).toBeGreaterThan(2);
    expect(sheet.querySelectorAll("[data-category-drilldown] button, [data-category-drilldown] [role=radio]").length).toBeLessThan(10);
  });

  it("the written field has the sell form's name, and no rule line says a field saves before Save", async () => {
    open();
    await screen.findByAltText("Photo 1");
    expect(screen.getByLabelText("Details")).toBeInTheDocument();
    expect(screen.queryByLabelText("Description")).toBeNull();
    expect(enListingParts["lp.ed.description"]).toBe(enSellSummary["sell.details"]);
    expect(esListingParts["lp.ed.description"]).toBe(esDeclPanels["sell.details"]);
    for (const line of [EDIT_RULE.instant, EDIT_RULE.checked, enListingParts["lp.ed.rule.instant"], esListingParts["lp.ed.rule.instant"]]) {
      expect(line).not.toMatch(/at once|right away|instantly|al instante|de inmediato/i);
    }
  });
});
