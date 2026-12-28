/**
 * Edit a live listing (audit 1028 D1-1; owner 2026-10-29, "REVIEW ONLY BIG CHANGES"). Opened from Manage listing.
 * declutter_edit_listing decides from the stored row what changed:
 *   - title, description or category: the automatic check runs again (hidden for those seconds); a clean result puts it
 *     back live by itself, a flag holds it for an admin. Open offers stay open and their buyers are told it changed
 *     (item B, owner 2026-10-29: only a failed automatic check holds a listing);
 *   - condition, size or the ways buyers can get it: saved at once, still live, offers stay open.
 * Photos (audit DC-8 / Q2476, migration 20261030061927): added and removed here with the sell form's own photo grid
 * (SellPhotos), held on the device until Save; a photo change follows the big-change rule above. New photos go up
 * before removed ones come off, so swapping the only photo never trips the one-photo minimum. Title, description,
 * condition and size use the sell form's own editors (the input style, ChipGroup), not native selects; the category uses
 * the sell form's CategoryDrillDown and the description is called "Details", as on the sell form (audit 1122 #54).
 * Every field saves with the one Save button.
 * The four tax confirmations go with every edit (the server refuses without them). TICK-1 (owner 2026-12-11): a seller
 * who already confirmed them is not asked to tick again; one line by Save says it. Price stays under "Change price".
 */
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/ErrorState";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useFeature } from "@/hooks/useFeature";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import {
  addPhotoSteadily, editListing, fetchItem, fetchItemHandovers, fetchPhotos, removePhoto, requestAiCheckWithRetry, setPhotoOrder,
  type DeclutterItem, type DeliverySize, type SellerHandover,
} from "@/lib/declutter/api";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { report } from "@/lib/errorLogger";
import { FULL_LISTING_COPY, DECLUTTER_MIN_PHOTOS } from "@/lib/declutter/photoRules";
import { ConditionMeanings } from "./ConditionMeanings";
import { CATEGORY_GROUPS, CONDITION_LABEL, SIZE_LABEL, TaxByPosting } from "./declutterUi";
import { TaxStatementsCheck } from "./TaxStatements";
import { useTaxTick } from "./useTaxTick";
import { SuggestCategory } from "@/components/SuggestCategory";
import { ChipGroup } from "./DeclutterSellSteps";
import { CategoryDrillDown } from "./CategoryDrillDown";
import { SellPhotos } from "./DeclutterSellPhotos";
import { moveTo } from "./heldPhotoReorder";
import { FieldLabel, SELL_INPUT } from "./SellFormParts";
import { SellHandoverChoices } from "./SellHandoverChoices";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import "@/lib/i18n/enListingParts";
import "@/lib/i18n/enDeclutter";
import type { MsgKey } from "@/lib/i18n/en";
import { t } from "@/lib/i18n/language";

/** What the seller is told after saving (item B: only a failed automatic check holds a listing). */
/** The English of each line (F260q: drawn from enListingParts lp.ed.*, whose English is held equal to these). */
export const EDIT_SAVED = {
  saved: "Saved.",
  live_again: "Saved. It's live with your changes.",
  held: "Saved. Someone from Louisiana Helpr will look at your changes before buyers see it again.",
} as const;

/** What the screen says before saving: which rule the change follows (the server decides). */
export const EDIT_RULE = {
  checked: "A new photo, title, description or category gets a quick automatic check, so it's hidden for a few seconds. Buyers with open offers are told it changed.",
  instant: "Condition, size and how buyers get it need no check. It stays up and offers stay open.",
} as const;

/** The words saved but a photo step failed (audit 11-20 night #1). */
class EditPhotoFailed extends Error {}

export function DeclutterEditListing({ item, onDone, onBack, onDirty }: {
  item: DeclutterItem;
  onDone: () => void;
  /** DEC-376: "Back" returns to the Manage menu (the parent asks first when there are unsaved edits). */
  onBack?: () => void;
  /** DEC-376: tells the sheet whether closing it would drop typed edits or held photos. */
  onDirty?: (dirty: boolean) => void;
}) {
  const qc = useQueryClient();
  const suggestOn = useFeature("suggest_category");
  const { user } = useCurrentUser();
  const sellerDeliveryOpen = useFeature("declutter_seller_delivery");
  const saved = useQuery({ queryKey: ["declutter", "handovers", item.id], queryFn: () => fetchItemHandovers(item.id) });
  const photos = useQuery({ queryKey: ["declutter", "item-photos", item.id], queryFn: () => fetchPhotos([item.id]) });
  const [title, setTitle] = useState(item.title);
  const [description, setDescription] = useState(item.description);
  const [category, setCategory] = useState(item.category);
  const [condition, setCondition] = useState(item.condition_stars);
  const [size, setSize] = useState<DeliverySize>(item.delivery_size);
  // DEC-352: start from the ways the listing already carries (fetchMyItems reads them), not just porch, so a Save
  // before the ways read lands can never drop meetup or seller delivery from a live listing.
  const startWays: SellerHandover[] = item.handovers?.length ? item.handovers : item.porch_ok ? ["porch"] : [];
  const [ways, setWays] = useState<SellerHandover[]>(startWays);
  const tax = useTaxTick(user?.id);
  const mustTick = tax.askBox && !tax.attested;
  const [asked, setAsked] = useState(false);
  // DC-8: photo changes wait on the device until Save.
  const [held, setHeld] = useState<File[]>([]);
  const [removed, setRemoved] = useState<string[]>([]);
  // DSE-09: the order the seller put the saved photos in, and a new photo picked as the cover; saved with everything else.
  const [order, setOrder] = useState<string[] | null>(null);
  const [coverFile, setCoverFile] = useState<File | null>(null);
  // The picked cover once it is up: a photo after it can fail, and Save again must still put it first.
  const [coverId, setCoverId] = useState<string | null>(null);
  useEffect(() => { if (saved.data) setWays(saved.data); }, [saved.data]);
  const free = item.price_cents === 0;
  const inOrder = (photos.data ?? []).filter((p) => !removed.includes(p.id));
  const at = (id: string) => { const i = order?.indexOf(id) ?? -1; return id === coverId ? -1 : i < 0 ? Number.MAX_SAFE_INTEGER : i; };
  const kept = order || coverId ? [...inOrder].sort((a, b) => at(a.id) - at(b.id)) : inOrder;
  const reordered = coverFile !== null || coverId !== null || kept.some((p, i) => p.id !== inOrder[i].id);
  const photoTotal = kept.length + held.length;
  const photosChanged = held.length > 0 || removed.length > 0;
  // DC-4: an older listing may still carry a stored 'delivery' tick; it is not a choice any more, so it is not sent.
  const sentWays: SellerHandover[] = free ? ["porch"] : ways.filter((w) => w !== "delivery");
  // The same rule the server runs, so the seller knows before saving (the server decides).
  const big = title.trim() !== item.title || description.trim() !== item.description || category !== item.category || photosChanged;
  const startedWays = (saved.data ?? startWays).slice().sort().join();
  const dirty = big || reordered || condition !== item.condition_stars || size !== item.delivery_size || ways.slice().sort().join() !== startedWays;
  useEffect(() => { onDirty?.(dirty); }, [dirty, onDirty]);
  useEffect(() => () => onDirty?.(false), [onDirty]);
  const save = useMutation({
    mutationFn: async (): Promise<keyof typeof EDIT_SAVED> => {
      const status = await editListing(item.id, { title: title.trim(), description: description.trim(), category, conditionStars: condition, deliverySize: size, handovers: sentWays });
      let coverPhotoId: string | null = null; // up in this save; one that went up in an earlier try is coverId (at())
      // New photos first, then the removed ones, so the listing always keeps one (too_few_photos).
      try {
      // DSE-01: each one leaves the waiting list as it goes up, so Save again after a failed photo never adds it twice.
      for (const f of held) { const id = await addPhotoSteadily(user!.id, item.id, f, FULL_LISTING_COPY); if (f === coverFile) { coverPhotoId = id; setCoverId(id); setCoverFile(null); } setHeld((h) => h.filter((x) => x !== f)); }
      for (const id of removed) { await removePhoto(id); setRemoved((r) => r.filter((x) => x !== id)); }
      } catch (err) {
        // Audit 11-20 night #1: the words are saved by now. A photo that failed used to skip the automatic check, so a
        // changed listing sat hidden until the server's sweep; the check is still asked for, and the seller is told
        // the words saved but the photo did not.
        report(err, { tags: { source: "DeclutterEditListing.photos" } });
        if (status !== "live" || held.length + removed.length > 1) { // more than one photo step: an earlier one may have landed
          await requestAiCheckWithRetry(item.id, { tries: 2 }).catch((e) => report(e, { tags: { source: "DeclutterEditListing.checkAfterPhotoFail" } }));
        }
        throw new EditPhotoFailed();
      }
      if (reordered) {
        // The server wants every photo of the listing exactly once, so they are read again after the adds and removes.
        const now = await fetchPhotos([item.id]);
        const cover = coverPhotoId ? now.filter((p) => p.id === coverPhotoId) : [];
        const rest = now.filter((p) => !cover.includes(p)).sort((a, b) => at(a.id) - at(b.id));
        try {
          await setPhotoOrder(item.id, [...cover, ...rest].map((p) => p.id));
        } catch (err) {
          // Everything else is saved by now and the check below still has to run, so this is said and the save goes on.
          report(err, { tags: { source: "DeclutterEditListing.order" } });
          toast.error(t("lp.ed.orderFailed"));
        }
      }
      if (status === "live" && !photosChanged) return "saved";
      // A big change: the automatic check judges the new words and photos now (asked twice); the server puts a clean
      // listing back live by itself. What the seller is told is read back from the row, never assumed.
      await requestAiCheckWithRetry(item.id, { tries: 2 });
      const now = await fetchItem(item.id);
      return now?.status === "live" ? "live_again" : "held";
    },
    onSuccess: (outcome) => {
      toast(t(`lp.ed.saved.${outcome}` as MsgKey));
      onDone();
    },
    onError: (err) => toast.error(err instanceof EditPhotoFailed ? t("lp.ed.photoFailed") : declutterErrorMessage(err)),
    onSettled: () => {
      for (const key of [["declutter", "mine"], ["declutter", "item", item.id], ["declutter", "handovers", item.id], ["declutter", "item-handovers", item.id], ["declutter", "item-photos", item.id]]) {
        void qc.invalidateQueries({ queryKey: key });
      }
    },
  });
  const ready = !mustTick && !tax.checking && title.trim().length >= 3 && sentWays.length > 0 && photoTotal >= DECLUTTER_MIN_PHOTOS && !!user && !photos.isLoading && !saved.isLoading && !saved.isError && !save.isPending;
  // Audit 11-20 night #2: Save was greyed out with no reason. It stays tappable and a tap says the first missing thing.
  const missing = photoTotal < DECLUTTER_MIN_PHOTOS ? (DECLUTTER_MIN_PHOTOS === 1 ? t("lp.ed.keepOne") : t("lp.ed.keepN", { n: DECLUTTER_MIN_PHOTOS }))
    : title.trim().length < 3 ? t("lp.ed.needTitle")
    : sentWays.length === 0 ? t("lp.ed.needWay")
    : mustTick ? t("lp.ed.needTick")
    : null;
  const trySave = async () => {
    if (ready && (await tax.confirm())) save.mutate();
    else setAsked(true);
  };
  return (
    <form className="space-y-5" data-edit-listing="" onSubmit={(e) => { e.preventDefault(); void trySave(); }}>
      <div className="space-y-2" data-edit-photos="">
        <p className="text-ds-14 font-semibold text-foreground">{t("lp.ed.photos")}</p>
        <SellPhotos
          uploaded={kept}
          held={held}
          onFiles={(picked) => setHeld((h) => [...h, ...picked])}
          onRemoveUploaded={(id) => setRemoved((r) => [...r, id])}
          onRemoveHeld={(i) => setHeld((h) => h.filter((_, j) => j !== i))}
          onReorderUploaded={(from, to) => { setOrder(moveTo(kept.map((p) => p.id), from, to)); if (to === 0) { setCoverFile(null); setCoverId(null); } }}
          onReorderHeld={(from, to) => setHeld((h) => moveTo(h, from, to))}
          onMakeCover={(i) => { setCoverFile(held[i]); setCoverId(null); }}
          coverHeld={coverFile ? held.indexOf(coverFile) : -1}
          uploading={0}
          aiPanel={null}
        />
        {photoTotal < DECLUTTER_MIN_PHOTOS && (
          <p className="text-ds-13 font-semibold text-destructive-ink" data-edit-photo-min="">{DECLUTTER_MIN_PHOTOS === 1 ? t("lp.ed.keepOne") : t("lp.ed.keepN", { n: DECLUTTER_MIN_PHOTOS })}</p>
        )}
      </div>
      <div className="space-y-2">
        <FieldLabel htmlFor="edit-title" text={t("lp.ed.title")} />
        <Input look="card" id="edit-title" value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} />
      </div>
      <div className="space-y-2">
        <FieldLabel htmlFor="edit-description" text={t("lp.ed.description")} />
        <Textarea id="edit-description" className={`${SELL_INPUT} h-auto py-3`} rows={4} maxLength={2000} value={description} onChange={(e) => setDescription(e.target.value)} />
      </div>
      {/* Audit 1122 #54: the sell form's own category picker (search, headings, then the category), not a wall of chips. */}
      <CategoryDrillDown label={t("lp.ed.category")} groups={CATEGORY_GROUPS} suggestBelow={suggestOn} value={category} onChange={setCategory} />
      {/* I1 (Q1836 a): same link as the sell forms. */}
      <SuggestCategory area="declutter" />
      <ChipGroup label={t("lp.ed.condition")} options={[5, 4, 3, 2, 1].map((n) => ({ value: String(n), label: CONDITION_LABEL[n] ? t(`decl.cond.${n}` as MsgKey) : String(n) }))} value={String(condition)} onChange={(v) => setCondition(Number(v))} />
      <ConditionMeanings />{/* VD2 item 1 (owner 12-12): what each condition means. */}
      <ChipGroup label={t("lp.ed.size")} options={(Object.keys(SIZE_LABEL) as DeliverySize[]).map((k) => ({ value: k, label: t(`decl.size.${k}` as MsgKey) }))} value={size} onChange={(v) => setSize(v as DeliverySize)} />
      {/* DEC-352: a failed ways read says so, with a retry; Save waits until the ways are known. */}
      {saved.isError
        ? <ErrorState variant="inline" title={t("lp.ed.waysFailed")} body={declutterErrorMessage(saved.error)} onRetry={() => void saved.refetch()} />
        : <SellHandoverChoices ways={ways} setWays={setWays} free={free} sellerDeliveryOpen={sellerDeliveryOpen} />}
      <p className="text-ds-13 text-muted-foreground" data-edit-review={big ? "yes" : "no"} aria-live="polite">
        {big ? t("lp.ed.rule.checked") : t("lp.ed.rule.instant")}
      </p>
      {tax.askBox ? <TaxStatementsCheck id="edit-tax" checked={tax.attested} onChange={tax.setAttested} free={free} /> : <TaxByPosting />}
      {asked && missing && <p className="text-ds-13 font-semibold text-destructive-ink" role="alert" data-edit-missing="">{missing}</p>}
      <Button type="submit" variant="primary" className="w-full rounded-full font-semibold" disabled={!user || photos.isLoading || saved.isLoading || saved.isError || save.isPending || tax.checking}>
        {save.isPending ? t("lp.ed.saving") : t("lp.ed.save")}
      </Button>
      {/* DEC-376: Back goes to the Manage menu (asking first when there are unsaved edits). */}
      {onBack && <Button type="button" variant="outline" className="w-full rounded-full font-semibold" disabled={save.isPending} onClick={onBack} data-edit-back="">{t("lp.m.back")}</Button>}
    </form>
  );
}
