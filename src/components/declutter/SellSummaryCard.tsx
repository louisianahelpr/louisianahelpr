/**
 * A NEW listing's "Claude's listing" card (owner 2026-10-29: "ai should always be doing most of the work for
 * declutter listing"). Claude fills the form from the photos (SellAiDraft.tsx); this card shows what it wrote as
 * one row per field, each with its own "Edit <field>" that opens just that field in place, using the sell form's
 * own controls (ChipGroup, the title box, the big price box). While Claude is writing the rows say so; when
 * Claude could not write it (or there are no photos yet), the empty rows say "Add …", so the screen never
 * dead-ends.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useFeature } from "@/hooks/useFeature";
import type { DeliverySize } from "@/lib/declutter/api";
import { formatPrice } from "@/lib/declutter/distance";
import { SuggestCategory } from "@/components/SuggestCategory";
import { ConditionMeanings } from "./ConditionMeanings";
import { titleSaysWorn } from "@/lib/declutter/conditionLabels";
import { ChipGroup } from "./DeclutterSellSteps";
import PriceHint from "./DeclutterPriceHint";
import RecentSold from "./DeclutterRecentSold";
import { AiPriceLine } from "./SellAiDraft";
import { CATEGORY_GROUPS, CATEGORY_LABEL, CONDITION_LABEL, SIZE_LABEL } from "./declutterUi";
import { CategoryDrillDown } from "./CategoryDrillDown";
import { SELL_INPUT, SellHowPaid, SellOffersToggle, SellPriceInput, SellYouGet } from "./SellFormParts";
import { SellMoreOptions } from "./SellMoreOptions";
import { SellTradesRow, tradesNeedPickup } from "./SellTradesRow";
import { SellGuestAiOffer } from "./SellGuestSignup";
import { priceCanPost } from "./sellForm";
import "@/lib/i18n/enDeclPanels";
import "@/lib/i18n/enSellSummary";
import "@/lib/i18n/enSellForm";
import { t, useLanguage } from "@/lib/i18n/language";
import type { MsgKey } from "@/lib/i18n/en";
import type { SellFlow } from "./useSellFlowState";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export type SummaryField = "title" | "price" | "category" | "condition" | "size" | "description";

/** F260q: the field's name in an Edit/Add button ("Edit price"), in the member's language. */
const fieldWord = (f: SummaryField) => t(`sell.field.${f}`);

function Row({ field, title, value, empty, open, onToggle, busy, children, extra, problem, instead }: {
  field: SummaryField;
  title: string;
  value: string;
  empty: boolean;
  open: boolean;
  onToggle: () => void;
  busy: boolean;
  children: ReactNode;
  extra?: ReactNode;
  /** What blocks Post in this row, once Post was tapped (audit DC-2: said in the row, not only by the button). */
  problem?: ReactNode;
  /** In place of Edit: a row with nothing to edit says what the seller can do instead (a free item's price). */
  instead?: { label: string; onClick: () => void };
}) {
  const verb = t(open ? "sell.done" : empty ? "sell.add" : "sell.edit");
  // Opening a row puts the cursor in it (audit posting 1030 #8): Edit, tap the box, type, Done was one tap too many.
  // Not the category search box (11-07): a phone keyboard would cover the headings the seller came to tap.
  const li = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (!open) return;
    li.current?.querySelector<HTMLElement>("input:not([type=checkbox]):not([type=search]), textarea, [role=radio][aria-checked=true]")?.focus();
  }, [open]);
  // Audit 11-10 F330: the written Details read as a bold heading; a paragraph of details is regular weight.
  return (
    <li ref={li} className="space-y-3 px-4 py-3.5" data-summary-row={field} data-sell-row={field}>
      {/* Design audit r2 #14: an open row's Done sits ON the label row. The global 44px button floor made it taller than
          the 13px label, so it hung below it, on a line of its own above the box; centred, with the extra height
          pulled back by -my-3 (the 44px tap area stays). */}
      <div className={`flex gap-3 ${open ? "items-center" : "items-start"}`} data-sell-row-head="">
        <div className="min-w-0 flex-1">
          <p id={`sell-row-${field}-title`} className="text-ds-13 font-semibold text-muted-foreground">{title}</p>
          {!open && (
            <p onClick={instead ? undefined : onToggle} className={`text-ds-15 [overflow-wrap:anywhere] ${instead ? "" : "cursor-pointer"} ${empty ? "text-muted-foreground" : field === "description" ? "text-foreground" : "font-semibold text-foreground"}`} data-summary-value="">
              {busy && empty ? t("sell.filling") : empty ? t(`sell.addField.${field}`) : value}
            </p>
          )}
        </div>
        {/* The name says which field ("Edit price"): an sr-only span's leading space is dropped from the computed name
            (it read "Editprice"), so the name is set whole; it starts with the visible word (labelInName). */}
        {instead ? (
          <Button type="button" variant="link" size="sm" onClick={instead.onClick} className="shrink-0 px-2 text-ds-14 font-bold text-[hsl(var(--sage-ink))]">{instead.label}</Button>
        ) : (
          <Button type="button" variant="link" size="sm" onClick={onToggle} aria-expanded={open} aria-label={`${verb} ${fieldWord(field)}`} className={`shrink-0 px-2 text-ds-14 font-bold text-[hsl(var(--sage-ink))]${open ? " -my-3" : ""}`}>
            {verb}
          </Button>
        )}
      </div>
      {open && !instead && children}
      {problem}
      {extra}
    </li>
  );
}

export function SellSummaryCard({ s, open, setOpen, priceExtras, problems, settingsRows, moreProblem, fold, selfFill: selfFillProp, onSelfFill }: {
  s: SellFlow;
  /** FTUD-88: the guest's "Fill it in myself" choice, held by the screen so its Post button says "Sign up to post". */
  selfFill?: boolean;
  onSelfFill?: () => void;
  /** DEC-320: before any photo, only the heading, one line and "Fill it in myself" (onOpen shows the rows). */
  fold?: { onOpen: () => void } | null;
  /** The seller's settings as rows below Details (owner 2026-11-01: "included with the posting info"): SellingSettingsRows. */
  settingsRows?: ReactNode;
  /** One of those rows blocks Post: More options opens so the words are seen. */
  moreProblem?: boolean;
  open: SummaryField | null;
  setOpen: (u: (o: SummaryField | null) => SummaryField | null) => void;
  priceExtras: ReactNode;
  problems?: Partial<Record<SummaryField, ReactNode>>;
}) {
  const { form, set, ai, hintAt, priceCents, sizePicked, setSizePicked, categoryKnown, setCategoryKnown, categoryPicked, setCategoryPicked, conditionKnown, setConditionKnown } = s;
  useLanguage();
  const busy = ai.state.status === "busy";
  const toggle = (f: SummaryField) => setOpen((o) => (o === f ? null : f));
  const row = (field: SummaryField) => ({ field, open: open === field, onToggle: () => toggle(field), busy, problem: problems?.[field] });
  const draft = ai.state.status === "done" ? ai.state.draft : null;
  // FTUD-223: a size is "our guess" only once something was guessed from: a photo, a category, or a kept/known size.
  const sizeGuessed = s.sizeKnown || categoryKnown || !!draft || s.photoCount > 0 || s.held.length > 0 || !!s.itemId;
  // VD-1 (owner 12-11): the photo tool's category is a guess until the seller picks or confirms one, and says so like
  // the size row. When it gave more than one, the 2-3 choices sit under the row, one tap to confirm.
  const catGuess = !!draft && !categoryPicked && form.category === draft.category;
  const catChoices = catGuess ? [...new Set(draft.categories?.length ? draft.categories : [draft.category])].filter((k) => CATEGORY_LABEL[k]).slice(0, 3) : [];
  const pickCategory = (v: string) => { set("category", v); setCategoryKnown(true); setCategoryPicked(true); setOpen(() => null); };
  // FTU-0840: a guest with a photo and no title yet is offered the writer (an account) before typing anything.
  const [selfFillOwn, setSelfFillOwn] = useState(false);
  const selfFill = selfFillProp ?? selfFillOwn;
  const setSelfFill = () => { setSelfFillOwn(true); onSelfFill?.(); };
  const suggestOn = useFeature("suggest_category");
  const offerWriter = s.isGuest && s.photoTotal > 0 && !form.title.trim() && !selfFill;
  // Not one of the owner's six, so it never blocks Post (DEC-313). Hidden while the photo tool is writing.
  // DEC-321 / FTU-1769: the size is always in sight, since it sets the delivery price. Until the seller picks one it is
  // our guess (the photo tool's answer, or the category's) and says so.
  // FTUD-223: nothing is guessed until a photo was read or a category is in, so until then the row says "Add a size".
  const sizeValue = SIZE_LABEL[form.deliverySize] ? `${t(`decl.size.${form.deliverySize}`)}${sizePicked ? "" : t("sf.sizeGuess")}` : "";
  const sizeRow = busy ? null : (
      <Row {...row("size")} title={t("sell.size")} value={sizeValue} empty={!sizeGuessed}>
        <ChipGroup labelHidden label={t("sell.size")} options={(Object.keys(SIZE_LABEL) as DeliverySize[]).map((k) => ({ value: k, label: t(`decl.size.${k}`) }))} value={sizeGuessed ? form.deliverySize : ""} onChange={(v) => { set("deliverySize", v as DeliverySize); setSizePicked(true); setOpen(() => null); }} />
        {/* FTUD-87: the seller learns buyers can pick Helpr delivery and why the size matters. */}
        {!form.free && <p className="text-ds-13 text-muted-foreground" data-size-explainer="">{t("sf.sizeExplain")}</p>}
      </Row>
  );
  const moreSummary = [
    ...(form.free ? [] : [t(s.offersWanted ? "sf.moreOffersOn" : "sf.moreOffersOff"), t(s.tradesWanted && !tradesNeedPickup(s.ways) ? "sf.moreTradesOn" : "sf.moreTradesOff")]),
    ...(!busy && sizeGuessed && sizeValue ? [sizeValue] : []),
  ];
  // One heading for both the folded card and the open one (only one renders), so the id is written once.
  const heading = <h2 id="sell-summary-head" className="font-display font-moment text-ds-20 font-semibold leading-tight text-foreground">{t("sell.yourListing")}</h2>;
  if (fold) {
    return (
      <section className="space-y-2" aria-labelledby="sell-summary-head" data-sell-summary-folded="">
        {heading}
        <p className="text-ds-14 text-muted-foreground">{t("sf.fillIn")}</p>
        <Button type="button" variant="link" size="wrapSm" className="justify-start px-0 text-left font-semibold text-[hsl(var(--sage-ink))]" data-sell-fill-myself="" onClick={fold.onOpen}>
          {t("sf.fillMyself")}
        </Button>
      </section>
    );
  }
  return (
    <section className="space-y-2" aria-labelledby="sell-summary-head">
      {heading}
      {offerWriter ? <SellGuestAiOffer onCreate={s.finishAsGuest} onSelf={() => { setSelfFill(); setOpen(() => "title"); }} /> : (
      <p className="text-ds-14 text-muted-foreground">
        {/* Owner 11-21: a guest's photos are never sent, so nothing is written for them until they have an account.
            Q4-33 DEC-322: the note says sign-up writes it (as the "Sign up and we'll write it" button does), not "fill it in yourself". */}
        {/* FTUD-88: a guest who chose "Fill it in myself" is told to fill each line, not that we write it. */}
        {s.isGuest ? t(selfFill ? "sf.gu.selfNote" : "sf.gu.aiNote2") : t(busy ? "sell.writing" : draft ? "sell.wrote" : s.photoTotal > 0 ? "sell.checkEach" : "sell.addPhotos")}
      </p>
      )}
      <ul className="divide-y divide-border overflow-hidden rounded-[20px] border border-border bg-card" aria-busy={busy} data-sell-summary={busy ? "busy" : draft ? "done" : "empty"}>
        <Row {...row("title")} title={t("sell.title")} value={form.title.trim()} empty={!form.title.trim()}>
          {/* Audit 11-10 F329: the row's own heading names the box (it read "Title" twice, a header and a label); a
              long pasted title was cut at 80 with no word, so the count shows and turns red at the limit. */}
          <div className="space-y-1.5">
            <Input look="card" id="sell-title" aria-labelledby="sell-row-title-title" maxLength={80} value={form.title} onChange={(e) => set("title", e.target.value)} placeholder={t("sell.titlePlaceholder")} />
            <p data-title-count="" className={`text-right text-ds-12 ${form.title.length >= 80 ? "font-semibold text-destructive-ink" : "text-muted-foreground"}`} aria-live="polite">
              {form.title.length}/80{form.title.length >= 80 ? t("sell.limit") : ""}
            </p>
          </div>
        </Row>
        <Row
          {...row("price")}
          title={t("sell.price")}
          value={form.free ? t("sell.free") : priceCents ? formatPrice(priceCents) : ""}
          empty={!form.free && !priceCents}
          instead={form.free ? { label: t("sell.chargeForIt"), onClick: () => { set("free", false); setOpen(() => "price"); } } : undefined}
          extra={<>
            {draft && !form.free && <AiPriceLine draft={draft} hideGroundedReason />}
            {!form.free && priceCanPost(priceCents) && <SellYouGet priceCents={priceCents} />}
            {/* FTU-0845 / V-226: every priced listing says it is free to list and how the money comes (worded true for sellers who already have a bank). */}
            {!form.free && <SellHowPaid />}
            {!form.free && <PriceHint category={form.category} conditionStars={form.conditionStars} place="near_you" at={hintAt} />}
            {/* VD-3 (owner 12-11): a few real sales with their prices, beside the range. */}
            {!form.free && <RecentSold category={form.category} conditionStars={form.conditionStars} at={hintAt} />}
            {priceExtras}
          </>}
        >
          {!form.free && <SellPriceInput s={s} />}
        </Row>
        <Row
          {...row("category")}
          title={t("sell.category")}
          value={`${CATEGORY_LABEL[form.category] ? t(`decl.cat.${form.category}` as MsgKey) : form.category}${catGuess ? t("sf.catGuess") : ""}`}
          empty={!categoryKnown}
          extra={catChoices.length >= 2 && open !== "category" ? (
            <div data-category-choices="">
              <p className="pb-1.5 text-ds-13 text-muted-foreground">{t("sf.catPick")}</p>
              <ChipGroup labelHidden label={t("sf.catPick")} options={catChoices.map((k) => ({ value: k, label: t(`decl.cat.${k}` as MsgKey) }))} value="" onChange={pickCategory} />
            </div>
          ) : undefined}
        >
          {/* FTU-0839 / V-230: "Other" is a starting value, so the row reads "Add a category" until the AI or the seller answers.
              FTUD-224: the picker doesn't show it as chosen either. */}
          <CategoryDrillDown label={t("sell.category")} groups={CATEGORY_GROUPS} suggestBelow={suggestOn} labelHidden value={categoryKnown ? form.category : ""} onChange={pickCategory} />
          {/* I1 (Q1836 a): "Other" always works; this sends a missing category to the admin queue (hidden switch suggest_category). */}
          <SuggestCategory area="declutter" />
        </Row>
        <Row {...row("condition")} title={t("sell.condition")} value={CONDITION_LABEL[form.conditionStars] ? t(`decl.cond.${form.conditionStars}` as MsgKey) : ""} empty={!conditionKnown}>
          <ChipGroup labelHidden label={t("sell.condition")} options={[5, 4, 3, 2, 1].map((n) => ({ value: String(n), label: t(`decl.cond.${n}` as MsgKey) }))} value={conditionKnown ? String(form.conditionStars) : ""} onChange={(v) => { set("conditionStars", Number(v)); setConditionKnown(true); }} />
          <ConditionMeanings />{/* VD2 item 1 (owner 12-12): what each condition means. */}
        </Row>
        {conditionKnown && form.conditionStars === 5 && titleSaysWorn(form.title) && <p className="text-ds-13 text-muted-foreground" data-sell-cond-clash="">{t("sell.condClash")}</p>}
        <Row {...row("description")} title={t("sell.detailsOptional")} value={form.description.trim()} empty={!form.description.trim()}>
          {/* Polish audit 11-27 #121: no inner label under the row heading ("Details" then "Anything else? (optional)");
              the box is named by the row heading and says what goes in it. */}
          <Textarea id="sell-desc" aria-labelledby="sell-row-description-title" className={`${SELL_INPUT} h-auto py-3`} rows={4} maxLength={2000} value={form.description} onChange={(e) => set("description", e.target.value)} placeholder={t("sell.detailsPlaceholder")} />
        </Row>
        {/* FTU-1696: the owner's six are the form; the rest is one closed row. Offers and trades (owner 11-08) are saved
            only with a new listing's Post; a saved draft sets them in Manage once it is up, so it has just its size row. */}
        {s.newListing ? (
          <SellMoreOptions summary={moreSummary} forceOpen={open === "size" || !!problems?.size || !!moreProblem}>
            <SellOffersToggle s={s} />
            <SellTradesRow s={s} />
            {sizeRow}
            {settingsRows}
          </SellMoreOptions>
        ) : <>{sizeRow}{settingsRows}</>}
      </ul>
    </section>
  );
}
