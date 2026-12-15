/**
 * Declutter wanted posts (docs/specs/declutter-wanted-price-hint.md, W1-W17).
 * Plain words only. (The fair-price hint is DeclutterPriceHint.tsx.)
 *
 *   WantedView     the "Wanted" tab inside /declutter: its OWN hub (owner 2026-10-30, via the lead), not a form:
 *                  a "Post what you're looking for" pill that opens the form in the shared sheet, "Your Wanted
 *                  posts" (each with what is for sale now at or under its price, and Close), and "Wanted near you"
 *                  (other members' open posts nearby; "I have this" answers one with one of your listings,
 *                  DeclutterWantedReplies). Shown only while 'declutter_wanted' is on for the member.
 *
 * A Wanted is ALWAYS visible to sellers near the poster (owner 2026-10-30: "Wanted exists so sellers reply"): the
 * "Let sellers near me reply" switch is gone, and what they see is said as plain text under the form.
 * The server enforces every rule (20261016053541, 20261021031757); this file only explains.
 */
import { useEffect, useId, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Camera, Search, X } from "lucide-react";
import { DeclutterEmptyCard } from "./DeclutterEmptyCard";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { AddPhotoTile } from "@/components/ui/AddPhotoTile";
import { ErrorState } from "@/components/ui/ErrorState";
import { Sheet, SheetContent, SheetFooter, SheetHero, SheetPrimaryAction, SheetSecondaryAction } from "@/components/ui/sheet";
import { EMPTY, clearWantedDraft, readWantedDraft, saveWantedDraft } from "./wantedDraft";
import { useAgeGate } from "@/hooks/useAgeGate";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useIsWebDesktop } from "@/hooks/useIsWebDesktop";
import { WantedIntro, WantedNearSection } from "./DeclutterWantedReplies";
import { useAnswerLinkWithoutArea } from "./useWantedAnswerLink";
import { DECLUTTER_OFFLINE_COPY, declutterErrorMessage } from "@/lib/declutter/errors";
import { CONNECTION_TROUBLE_COPY } from "@/lib/networkFailure";
import { formatPrice } from "@/lib/declutter/distance";
// DEC-415 (owner 11-27, "One price, fee included"): the poster's card shows a seller's reply and a match at the buyer's
// one fee-included figure, the same number Buying and the item page show. FTUD-17: the budget ("up to") too.
import { buyerPriceLabel, oneItemTotalDollars } from "./BuyerPrice";
import { DeclutterTabBones } from "./DeclutterSkeletons";
import { NextStep } from "@/components/ui/NextStep";
import { checkoutAmounts } from "@/lib/declutter/money";
import { ConfirmSheet } from "./DeclutterConfirmSheet";
import { t, useLanguage } from "@/lib/i18n/language";
import { useCloseOnBack } from "@/hooks/useCloseOnBack";
import { useWantedKeepUp } from "./useWantedKeepUp";
import { byWords, dealWords, photoStateWords, postTimeLeft, unansweredMatches, wantedNextStep } from "./wantedCardWords";
import "@/lib/i18n/enDeclSell";
import { photoPublicUrl } from "@/lib/declutter/api";
import { WANTED_CATEGORY_PARAM, WANTED_POST_PARAM, WANTED_WHAT_PARAM } from "@/lib/declutter/sellChooser";
import {
  WANTED_PHOTO_MAX,
  WANTED_RADIUS_CHOICES,
  addWantedPhoto,
  checkWantedPhotos,
  closeWanted,
  createWanted,
  wantedMaxCents,
  fetchMyWanted,
  removeWanted,
  removeWantedPhoto,
  reopenWanted,
  retryWantedPhotoDeletes,
  updateWanted,
  wantedFormProblems,
  type WantedForm,
  type WantedFormProblems,
  type WantedPost,
  type WantedReply,
} from "@/lib/declutter/wanted";
import { FallbackImg } from "./FallbackImg";
import { ProblemPhotoPicker } from "./DeclutterProblemPhotos";
import { TwoStepCategoryPicker } from "@/components/ui/TwoStepCategoryPicker";
import { CATEGORY_PICKER_GROUPS } from "@/lib/declutter/categoryIcons";
import { CATEGORY_LABEL, DeclutterNotice } from "./declutterUi";
import { Chip } from "./DeclutterFilterPanel";
import { useDeclutterOrigin } from "./useDeclutterOrigin";
import { DeclutterMilesFrom } from "./DeclutterMilesFrom";
import { focusSheetItself } from "./focusSheetItself";
import { Input } from "@/components/ui/input";
import { HiddenFileInput } from "@/components/ui/HiddenFileInput";
import "@/lib/i18n/enDeclPanels";
import { formatName } from "@/lib/utils";

const FORM_ID = "wanted-form";

/** Design audit 11-17 #10: the shared form-label size (ui/label: 13 px semibold), the same as Edit profile, Sign up and
 * the photo picker's "Photos (optional, up to 3)"; the 15 px labels read 17 px beside a 12 px one. */
const FIELD_LABEL = "block text-ds-13 font-semibold text-foreground/80";

/** What sellers near the poster see (shown under the form, in place of the old switch). */
const WANTED_SELLERS_SEE = () => t("dsl.w.sellersSee");

type FieldsProps = {
  form: WantedForm;
  setForm: (next: (f: WantedForm) => WantedForm) => void;
  problems: WantedFormProblems;
  onSubmit: () => void;
  /** The photo picker (optional, up to 3: the problem form's shared ProblemPhotoPicker). */
  photos: ReactNode;
  /** Audit W2: where the post is placed (the form never said), in plain words. */
  where: string;
};

/** Audit 10-30 #18, #22: a field's problem sits beside it, and the field points at it for a screen reader. */
function FieldProblem({ id, text }: { id: string; text?: string }) {
  if (!text) return null;
  return <p id={id} className="text-ds-13 text-destructive-ink" role="alert">{text}</p>;
}

/** What the most you'd pay comes to for the buyer (audit 10-30 #10): the fee is 5% + 70 cents, money.ts's own sum. */
function feeLine(maxPrice: string): string | null {
  const typed = wantedMaxCents(maxPrice);
  const valid = typed !== null && typed >= 100 && typed <= 100_000 && typed % 100 === 0;
  // Polish audit 11-27 #2 (owner: "One price, fee included"; delete the Wanted example): until a price is typed there is
  // no line at all (it was "For example, a $30 item costs $32.20 with our fee.", Q2578's example).
  if (!valid) return null;
  return t("dsl.w.feeTyped", { price: formatPrice(typed), total: formatMoneyExact(checkoutAmounts([typed]).totalCents) });
}

/** FTUD-17: the poster's budget as what they would pay for it, fee included (buyNowTotalCents, 5% + 70c). */
export function wantedBudgetLine(maxCents: number, miles: number): string {
  return t("dsl.wv.upToWithFee", { price: oneItemTotalDollars(maxCents), miles });
}

function formatMoneyExact(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

/** The form's fields; the sheet's footer holds Cancel and "Post wanted" (it submits this form). */
function WantedFormFields({ form, setForm, problems, onSubmit, photos, where }: FieldsProps) {
  const input = "h-12 w-full min-w-0 rounded-2xl border border-input glass-field px-4 text-ds-15";
  const fee = feeLine(form.maxPrice);
  return (
    // Board 116 "Post a Wanted", kept to what the server stores (declutter_create_wanted: words, category, highest price,
    // distance). How you'd get it and details are NOT built, by choice: DEC-439, owner pick Q25c (12-15) "not now",
    // keep Wanted simple until people use it (1 post on prod at the 12-03 audit). Revisit with real Wanted use.
    <form
      id={FORM_ID}
      className="space-y-4"
      aria-label={t("dsl.w.title")}
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
    >
      <div className="space-y-1">
        {/* Area 06b M3 (design audit 11-18): the title already asks "What are you looking for?", so the label does not ask
            again. Polish audit 11-27 #58: a field with only a placeholder had no label at all, so it reads "Item", painted
            like the other labels; the example still reads as one ("e.g. kids bike"). */}
        <label className={FIELD_LABEL} htmlFor="wanted-what">{t("dsl.w.lookingFor")}</label>
        <Input id="wanted-what" className="w-full min-w-0" maxLength={60} value={form.what} placeholder={t("dsl.w.example")} enterKeyHint="next" aria-required="true"
          aria-invalid={problems.what ? true : undefined} aria-describedby={problems.what ? "wanted-what-problem" : undefined}
          onChange={(e) => setForm((f) => ({ ...f, what: e.target.value }))} />
        <FieldProblem id="wanted-what-problem" text={problems.what} />
      </div>
      {/* Its own row (tester 10-30): beside "Up to" at 375 its subs wrapped in a half-width column, and opening it left
          an empty column under "Up to". */}
      <div className="min-w-0 space-y-1" data-wanted-category-row="">
        <label className={FIELD_LABEL} htmlFor="wanted-category">{t("dsl.w.category")}</label>
        <TwoStepCategoryPicker id="wanted-category" value={form.category} placeholder={t("dsl.w.pickOne")}
          onChange={(category) => setForm((f) => ({ ...f, category }))} groups={CATEGORY_PICKER_GROUPS} triggerClassName="border-input" />
        <FieldProblem id="wanted-category-problem" text={problems.category} />
      </div>
      <div className="min-w-0 space-y-1">
        <label className={FIELD_LABEL} htmlFor="wanted-max">{t("dsl.w.most")}</label>
        <div className={`${input} flex items-center gap-1`}>
          {/* Audit W8: the "$" turns rust only once a price is typed, so the grey 30 never reads as a set price. */}
          <span aria-hidden className={`font-semibold ${form.maxPrice ? "text-[hsl(var(--burnt-sienna))]" : "text-muted-foreground"}`} data-wanted-dollar="">$</span>
          <input id="wanted-max" className="w-full min-w-0 self-stretch rounded-xl bg-transparent font-semibold text-[hsl(var(--burnt-sienna))] outline-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring placeholder:font-normal placeholder:text-muted-foreground"
            inputMode="numeric" value={form.maxPrice} enterKeyHint="done" aria-required="true"
            aria-invalid={problems.maxPrice ? true : undefined} aria-describedby={[problems.maxPrice && "wanted-max-problem", fee && "wanted-max-fee"].filter(Boolean).join(" ") || undefined}
            onChange={(e) => setForm((f) => ({ ...f, maxPrice: e.target.value }))} />
        </div>
        {fee && <p id="wanted-max-fee" className="text-ds-13 text-muted-foreground" data-wanted-fee="">{fee}</p>}
        <FieldProblem id="wanted-max-problem" text={problems.maxPrice} />
      </div>
      <div className="space-y-1">
        <p id="wanted-within" className={FIELD_LABEL}>{t("dsl.w.within")}</p>
        {/* Browse's distance chips (DeclutterFilterPanel's Chip), not an 11px segmented control (lead walkthrough
            2026-10-28, shot 39: "Within" read tiny beside the 15px fields). */}
        <div role="group" aria-labelledby="wanted-within" className="flex flex-wrap gap-2" data-wanted-within="">
          {WANTED_RADIUS_CHOICES.map((m) => (
            <Chip key={m} on={form.radius === m} onClick={() => setForm((f) => ({ ...f, radius: m }))}>{`${m} mi`}</Chip>
          ))}
        </div>
        {/* DEC-441: the measured-from line sits under the chips it explains. */}
        <p className="text-ds-13 text-muted-foreground" data-wanted-where="">{where}</p>
      </div>
      {/* Owner 2026-10-30: a photo of what you're looking for, like a quick listing (shown on your post and on
          "Wanted near you" cards). */}
      {photos}
      <FieldProblem id="wanted-radius-problem" text={problems.radius} />
      <div className="space-y-1 text-ds-13 text-muted-foreground" data-wanted-privacy="">
        <p>{WANTED_SELLERS_SEE()}</p>
        <p>{t("dsl.w.stays")}</p>
      </div>
    </form>
  );
}

/** "Post what you're looking for": the form in the shared bottom sheet (a side panel on the desktop website). */
function WantedFormSheet({ open, at, userId, onClose, where, editing = null, prefill = null }: { open: boolean; at: { lat: number; lng: number } | null; userId: string; onClose: () => void; where: string; editing?: WantedPost | null; prefill?: Partial<WantedForm> | null }) {
  const webDesktop = useIsWebDesktop();
  useLanguage();
  useCloseOnBack(open, onClose); // FTU-1326: phone Back closes the form, as it does the Free sheets
  const qc = useQueryClient();
  // Audit 10-30 #9: Edit opens this form on the post's own words. An edit never touches the new-post draft.
  const [form, setForm] = useState<WantedForm>(() => editing
    ? { what: editing.what, category: editing.category, maxPrice: String(editing.max_price_cents / 100), radius: WANTED_RADIUS_CHOICES.find((m) => m === editing.radius_miles) ?? EMPTY.radius }
    // A3-99: a search that found nothing brings its words (and category) in over the saved draft's.
    : { ...readWantedDraft(), ...prefill });
  useEffect(() => { if (!editing) saveWantedDraft(form); }, [form, editing]);
  const [files, setFiles] = useState<File[]>([]);
  const [problems, setProblems] = useState<WantedFormProblems>({});
  const post = useMutation({
    // The post first, then its photos (each attaches to the new post's own folder). A photo that fails never takes
    // the post down with it: the post stays up, and the poster is told to add that photo again from the post.
    mutationFn: async () => {
      if (editing) {
        await updateWanted(editing.id, form);
        return 0;
      }
      if (!at) throw new Error("no_area"); // DEC-431: only a new post needs the area; an edit does not
      const id = await createWanted(form, at);
      let failed = 0;
      for (const f of files.slice(0, WANTED_PHOTO_MAX)) {
        try { await addWantedPhoto(userId, id, f); } catch (err) { failed += 1; console.warn("[declutter] Wanted photo not added", err); }
      }
      if (files.length > failed) checkPhotosInBackground(id);
      return failed;
    },
    onSuccess: (failed) => {
      setForm(EMPTY);
      if (!editing) clearWantedDraft();
      setFiles([]);
      setProblems({});
      if (editing) toast(t("dsl.w.saved"));
      else if (failed > 0) toast.error(failed === 1 ? t("dsl.w.photoFailedOne") : t("dsl.w.photoFailedMany", { n: failed }));
      // Audit 10-30 #4: what matching really does. It looks for any of the words, and a match can be missed.
      else toast(t("dsl.w.posted"));
      void qc.invalidateQueries({ queryKey: ["declutter", "wanted"] });
      onClose();
    },
    // D4-14: offline mid-post says so; the form keeps what was typed (it clears only on success).
    onError: (err) => {
      const msg = declutterErrorMessage(err);
      toast.error(msg === DECLUTTER_OFFLINE_COPY || msg === CONNECTION_TROUBLE_COPY ? t("dsl.w.keptTyped", { msg }) : msg);
    },
  });
  // Audit 11-10 F347: once Post has shown the field problems, each change re-checks the form and drops the lines under
  // fields that are now right (the others stay; no new line appears for a field the member has not fixed yet).
  const edit = (next: (f: WantedForm) => WantedForm) => setForm((f) => {
    const after = next(f);
    setProblems((shown) => {
      const keys = Object.keys(shown) as (keyof WantedFormProblems)[];
      if (keys.length === 0) return shown;
      const now = wantedFormProblems(after);
      const kept: WantedFormProblems = {};
      for (const k of keys) if (now[k]) kept[k] = now[k];
      return kept;
    });
    return after;
  });
  const submit = () => {
    if (post.isPending) return;
    const p = wantedFormProblems(form);
    setProblems(p);
    if (Object.keys(p).length === 0) post.mutate();
    else if (p.what) document.getElementById("wanted-what")?.focus();
    else if (p.category) document.getElementById("wanted-category")?.focus();
    else if (p.maxPrice) document.getElementById("wanted-max")?.focus();
  };
  return (
    <Sheet open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <SheetContent side="bottom" floor={!webDesktop} onOpenAutoFocus={focusSheetItself}
        className={`bg-premium-page max-h-[90dvh] overflow-y-auto ${webDesktop ? "sm:max-w-[520px]" : ""}`} data-wanted-sheet="">
        <SheetHero title={editing ? t("dsl.w.editTitle") : t("dsl.w.title")} />
        <div className="mt-2">
          <WantedFormFields form={form} setForm={edit} problems={problems} onSubmit={submit}
            photos={editing ? null : <ProblemPhotoPicker files={files} onChange={setFiles} disabled={post.isPending} fieldLabel />} where={editing ? t("dsl.w.measured") : where} />
        </div>
        {/* Audit 10-30 #18: at 375 the form is taller than the sheet; the buttons stay in view as it scrolls. */}
        <SheetFooter className="sticky bottom-0 z-10 mt-4 bg-premium-page pt-2" data-wanted-footer="">
          <SheetSecondaryAction onClick={onClose}>{t("dsl.w.cancel")}</SheetSecondaryAction>
          <SheetPrimaryAction type="submit" form={FORM_ID} disabled={post.isPending}>{post.isPending ? (editing ? t("dsl.w.saving") : t("dsl.w.posting")) : editing ? t("dsl.w.save") : t("dsl.w.post")}</SheetPrimaryAction>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

/** Where one reply stands, from the poster's side (the offer card in Buying is where it is answered). */
function replyStatus(r: WantedReply): string {
  // A3-77: the seller's offer closes at respond_by; the poster's row says by when.
  if (r.status === "open") return r.awaiting === "buyer" ? (r.respond_by ? t("dsl.wv.answerBy", { time: byWords(r.respond_by) }) : t("dsl.wv.waitingYou")) : t("dsl.wv.waitingSeller");
  if (r.status === "accepted" && dealWords(r)) return dealWords(r)!; // DEC-416
  return t({ accepted: "dsl.wv.accepted", declined: "dsl.wv.declined", expired: "dsl.wv.expired", withdrawn: "dsl.wv.withdrawn", voided: "dsl.wv.ended" }[r.status] as "dsl.wv.ended");
}

/** A3-62: the step names the offer and its deadline (the earliest reply with one that waits on the poster). */
function firstReplyToAnswer(replies: WantedReply[]): WantedReply | undefined {
  return replies.filter((r) => r.status === "open" && r.awaiting === "buyer" && r.respond_by)
    .sort((a, b) => Date.parse(a.respond_by!) - Date.parse(b.respond_by!))[0];
}

/** The sellers' replies to one of your posts: which listing, which seller (First L.), what price, where it stands. */
function WantedReplies({ replies, quietWhenEmpty = false }: { replies: WantedReply[]; quietWhenEmpty?: boolean }) {
  // FTU-1315: on an open post the step line already says nobody has answered; no second grey line saying it again.
  if (replies.length === 0) return quietWhenEmpty ? null : <p className="text-ds-13 text-muted-foreground" data-wanted-replies="none">{t("dsl.wv.noOffers")}</p>;
  const toAnswer = replies.filter((r) => r.status === "open" && r.awaiting === "buyer");
  const first = firstReplyToAnswer(replies);
  // DEC-434 / FTU-1316: the link opens the offer it is about (the earliest deadline), not the top of Buying.
  const answerTarget = first ?? toAnswer[0];
  return (
    <div className="space-y-1" data-wanted-replies="">
      <p className="text-ds-14 font-semibold">{replies.length === 1 ? t("dsl.wv.oneOffer") : t("dsl.wv.offers", { n: replies.length })}</p>
      <ul className="space-y-1">
        {replies.map((r) => (
          <li key={r.offer_id} className="flex min-w-0 items-center gap-3" data-wanted-reply={r.offer_id}>
            {/* Audit 10-30 #19: the listing's photo, not only a line of text. */}
            {r.photo_path && <FallbackImg src={photoPublicUrl(r.photo_path)} alt="" className="h-11 w-11 shrink-0 rounded-lg bg-photo-empty object-cover" data-wanted-reply-photo="" />}
            {/* DEC-444: the title on its own line, then who, the price and where it stands. */}
            <span className="min-w-0 [overflow-wrap:anywhere]">
              <Link to={`/declutter/item/${r.item_id}`} className="link-standard flex min-h-11 items-center text-ds-15 font-semibold">{r.item_title}</Link>
              <span className="block text-ds-13 text-muted-foreground" data-wanted-reply-meta="">
                {formatName(r.seller_name)}{" · "}{oneItemTotalDollars(r.amount_cents)}{" · "}{replyStatus(r)}
              </span>
            </span>
          </li>
        ))}
      </ul>
      {first && <NextStep className="!text-ds-14" value={{ who: "you", text: t("dsl.wv.answerOffer", { name: first.seller_name, price: oneItemTotalDollars(first.amount_cents), time: byWords(first.respond_by!) }) }} />}
      {answerTarget && <Link to={`/declutter?tab=buying&offer=${answerTarget.offer_id}`} className="link-standard inline-flex min-h-11 items-center text-ds-13 font-semibold">{t("dsl.wv.answerInBuying")}</Link>}
    </div>
  );
}

/** Your post's photos: each with Remove, and Add a photo while it is open and has fewer than 3. */
/** Audit 10-30 #8: runs behind the screen, because the post is already up. The poster hears only about a held photo. */
function checkPhotosInBackground(wantedId: string) {
  void checkWantedPhotos(wantedId).then((held) => {
    if (held) toast(t("dsl.wv.photoHeld"));
  });
}

function WantedPostPhotos({ post, userId }: { post: WantedPost; userId: string }) {
  const qc = useQueryClient();
  const inputId = useId();
  const refresh = () => void qc.invalidateQueries({ queryKey: ["declutter", "wanted"] });
  const add = useMutation({ mutationFn: (f: File) => addWantedPhoto(userId, post.id, f), onSuccess: () => { refresh(); checkPhotosInBackground(post.id); }, onError: (err) => toast.error(declutterErrorMessage(err)) });
  const remove = useMutation({ mutationFn: (p: string) => removeWantedPhoto(post.id, p), onSuccess: refresh, onError: (err) => toast.error(declutterErrorMessage(err)) });
  const open = post.status === "open";
  if (post.photo_paths.length === 0 && !open) return null;
  const busy = add.isPending || remove.isPending;
  return (
    <ul className="flex flex-wrap gap-2" aria-label={t("dsl.wr.photos")} data-wanted-photos="">
      {post.photo_paths.map((p, i) => (
        <li key={p} className="relative w-20">
          <FallbackImg src={photoPublicUrl(p)} alt={t("dsl.wv.photoOf", { n: i + 1, what: post.what })} className="h-20 w-full rounded-xl bg-photo-empty object-cover" />
          {photoStateWords(post, p) && <p className="mt-1 text-ds-12 leading-tight text-muted-foreground" data-wanted-photo-state="">{photoStateWords(post, p)}</p>}
          {open && (
            <Button type="button" variant="ghost" size="iconCompact" aria-label={t("dsl.wv.removePhoto", { n: i + 1 })} disabled={busy}
              className="absolute -right-2 -top-2 [&_svg]:size-4" onClick={() => remove.mutate(p)}>
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-background/90 text-foreground shadow" aria-hidden>
                <X className="h-4 w-4" />
              </span>
            </Button>
          )}
        </li>
      ))}
      {open && post.photo_paths.length < WANTED_PHOTO_MAX && (
        <li>
          <HiddenFileInput id={inputId} accept="image/*" tabIndex={-1} disabled={busy}
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f && f.type.startsWith("image/")) add.mutate(f); }} />
          <AddPhotoTile disabled={busy} onClick={() => document.getElementById(inputId)?.click()}
            className="gap-1 text-ds-12 font-semibold text-[hsl(var(--bark))] dark:text-foreground">
            <Camera className="h-5 w-5" aria-hidden />
            {add.isPending ? t("dsl.wv.adding") : t("dsl.wv.addPhoto")}
          </AddPhotoTile>
        </li>
      )}
    </ul>
  );
}

/** Audit W2: where a new post is placed, from where the hub found you. */
export function wantedWhereWords(source: "device" | "profile" | "zip" | "parish" | null): string {
  if (source === "device") return t("dsl.wv.whereDevice");
  if (source === "parish") return t("dsl.wv.whereParish");
  return t("dsl.wv.whereZip");
}

const STATUS_WORDS: Record<WantedPost["status"], "dsl.wv.open" | "dsl.wv.closedWord" | "dsl.wv.expired"> = {
  open: "dsl.wv.open",
  closed: "dsl.wv.closedWord",
  expired: "dsl.wv.expired",
};

function WantedRow({ post, userId, onEdit }: { post: WantedPost; userId: string | null; onEdit: (post: WantedPost) => void }) {
  const qc = useQueryClient();
  const [confirmRemove, setConfirmRemove] = useState(false);
  // F349 (audit 11-10): "Close" sat next to "Edit" with no confirm while "Remove" had one; it is "Stop looking" behind a sheet.
  const [confirmStop, setConfirmStop] = useState(false);
  const refresh = () => void qc.invalidateQueries({ queryKey: ["declutter", "wanted"] });
  const again = useMutation({
    mutationFn: () => reopenWanted(post.id),
    onSuccess: () => { toast(t("dsl.wv.postedAgain")); refresh(); },
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  const { keepUp, endsSoon } = useWantedKeepUp(post, refresh); // DEC-429
  const remove = useMutation({
    mutationFn: () => removeWanted(post.id),
    onSuccess: () => { toast(t("dsl.wv.removed")); setConfirmRemove(false); refresh(); },
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  // Audit 10-30 #16: buying from an answer doesn't close the post, so ask once one is accepted.
  // A3-77: an accepted answer still waiting in the cart is "check out by <time>", never "close this post" (closing
  // then could leave it unpaid and the item goes back up). Close this post shows once it is paid; a server before
  // 20261102013814 sends no paid, and keeps the old line.
  const accepted = post.status === "open" ? post.replies.filter((r) => r.status === "accepted") : [];
  const payBy = accepted.find((r) => r.checkout_by && !r.paid);
  const gotIt = !payBy && accepted.some((r) => r.paid === true || r.paid === undefined);
  const openReplies = post.replies.filter((r) => r.status === "open").length;
  const close = useMutation({
    mutationFn: () => closeWanted(post.id),
    onSuccess: () => {
      // Audit W5: an answer already sent stays open in Buying; closing the post does not withdraw it, so say so.
      toast(openReplies > 0
        ? (openReplies === 1 ? t("dsl.wv.closedOne") : t("dsl.wv.closedMany", { n: openReplies }))
        : t("dsl.wv.closedNone"));
      setConfirmStop(false);
      void qc.invalidateQueries({ queryKey: ["declutter", "wanted"] });
    },
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  // Audit 10-30 #19: a listing that already answered is shown as its answer, not a second time as a match.
  const matches = unansweredMatches(post); // DEC-416: a deal that fell through is a match again
  // wantedNextStep's "answer the reply" step (not closed or expired, a reply waits on you) that WantedReplies words exactly.
  const replyStepBelow = post.status !== "closed" && post.status !== "expired" && !!firstReplyToAnswer(post.replies);
  return (
    <li className="rounded-2xl border border-border bg-card p-4 space-y-2" data-wanted-post={post.id}>
      <div className="flex items-start justify-between gap-3 min-w-0">
        <div className="min-w-0">
          <p className="font-semibold line-clamp-2 break-words" title={post.what}>{post.what}</p>
          <p className="text-ds-13 text-muted-foreground">
            {/* FTUD-17: the budget in the same fee-included figure the replies and matches below show ($30 -> "up to $32.20
                with fee"), so a $32.20 reply never looks like it ignored a "$30" budget. */}
            {CATEGORY_LABEL[post.category] ?? t("dsl.wv.other")} · {wantedBudgetLine(post.max_price_cents, post.radius_miles)}
            {/* A3-62 / F349: the card said "Open", "Open until Dec 10" and "29 days left" at once; now one "29 days left" here. */}
            {post.status === "open" && post.expires_at && postTimeLeft(post.expires_at) && ` · ${postTimeLeft(post.expires_at)}`}
          </p>
        </div>
        {post.status !== "open" && (
          <span className="shrink-0 rounded-full bg-muted px-2.5 py-1 text-ds-11 font-medium" data-status={post.status}>
            {t(STATUS_WORDS[post.status])}
          </span>
        )}
      </div>
      {/* Polish 12-2 #205: when the replies below say "Next: answer <seller>'s $X offer · by <time>", the card's general
          "Next: answer the seller's reply in Buying" was the same step twice; only the specific one shows then. */}
      {!replyStepBelow && <NextStep value={wantedNextStep(post, gotIt, payBy?.checkout_by ?? null)} />}
      {userId && <WantedPostPhotos post={post} userId={userId} />}
      <WantedReplies replies={post.replies} quietWhenEmpty={post.status === "open"} />
      {post.status === "open" && (
        matches.length === 0 ? (
          // A3-62: a seller's reply under the price is a match, so the line can't say "nothing" next to it.
          // FTU-1315: with no replies either, the step line above already says nothing has come yet.
          (post.replies ?? []).length > 0 ? <p className="text-ds-13 text-muted-foreground" data-wanted-no-matches="">{t("dsl.wv.noOtherMatch")}</p> : null
        ) : (
          <div className="space-y-1">
            <p className="text-ds-14 font-semibold">{t("dsl.wv.forSaleNow")}</p>
            <ul className="space-y-1">
              {matches.map((m) => (
                <li key={m.id} className="min-w-0">
                  <Link to={`/declutter/item/${m.id}`} className="link-standard flex min-h-11 items-center truncate text-ds-13" title={`${m.title}, ${buyerPriceLabel(m.price_cents, t("dsl.wv.free"))}`}>
                    {m.title} · {buyerPriceLabel(m.price_cents, t("dsl.wv.free"))}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )
      )}
      {payBy && (
        <Link to={`/declutter?tab=buying&offer=${payBy.offer_id}`} className="link-standard inline-flex min-h-11 items-center text-ds-13 font-semibold" data-wanted-pay-by="">{t("dsl.wv.checkOut")}</Link>
      )}
      {post.status === "open" ? (
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" className="rounded-full" onClick={() => onEdit(post)}>{t("dsl.wv.edit")}</Button>
          {endsSoon && (
            <Button type="button" variant="outline" size="sm" className="rounded-full" disabled={keepUp.isPending} onClick={() => keepUp.mutate()} data-wanted-keep-up="">
              {t("dsl.wanted.keepUp")}
            </Button>
          )}
          <Button type="button" variant="outline" size="sm" className="rounded-full" onClick={() => setConfirmStop(true)}>
            {t("dsl.wv.stop")}
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" className="rounded-full" disabled={again.isPending} onClick={() => again.mutate()}>{t("dsl.wv.postAgain")}</Button>
          <Button type="button" variant="outline" size="sm" className="rounded-full" onClick={() => setConfirmRemove(true)}>{t("dsl.wv.remove")}</Button>
        </div>
      )}
      <ConfirmSheet open={confirmStop} title={t("dsl.wv.stopTitle")} confirmLabel={t("dsl.wv.stop")} pending={close.isPending} onConfirm={() => close.mutate()} onClose={() => setConfirmStop(false)} testId="wanted-stop">
        {t("dsl.wv.stopBody")}
      </ConfirmSheet>
      <ConfirmSheet open={confirmRemove} title={t("dsl.wv.removeTitle")} confirmLabel={t("dsl.wv.remove")} pending={remove.isPending} onConfirm={() => remove.mutate()} onClose={() => setConfirmRemove(false)} testId="wanted-remove">
        {t("dsl.wv.removeBody")}
      </ConfirmSheet>
    </li>
  );
}

export function WantedView() {
  // Audit 11-30 #41: the hub in the member's language (enDeclSell dsl.wh.*).
  useLanguage();
  const { underAge } = useAgeGate();
  const { user } = useCurrentUser();
  const { origin, askDevice, asked, asking, canAskAgain, deviceNote, zip } = useDeclutterOrigin();
  const mine = useQuery({ queryKey: ["declutter", "wanted"], queryFn: fetchMyWanted });
  // B67: a photo delete that failed on a bad connection is tried again on the next visit.
  const userId = user?.id;
  useEffect(() => { void retryWantedPhotoDeletes(userId); }, [userId]);
  // The sell chooser's "Looking for something? Post a Wanted" (?post=1, owner 2026-10-30) opens the form at once
  // (it shows once the area is known, as the button does).
  const [params, setParams] = useSearchParams();
  const [posting, setPosting] = useState(() => params.get(WANTED_POST_PARAM) === "1");
  // A3-99: Browse's "Ask for ..." under an empty search carries the words (and a category filter) into the form.
  const [prefill] = useState<Partial<WantedForm> | null>(() => {
    const what = (params.get(WANTED_WHAT_PARAM) ?? "").trim().slice(0, 60);
    const category = params.get(WANTED_CATEGORY_PARAM) ?? "";
    const out: Partial<WantedForm> = {};
    if (what) out.what = what;
    if (category && category in CATEGORY_LABEL) out.category = category;
    return Object.keys(out).length ? out : null;
  });
  // Audit 10-30 #13: the ask is used up once read, or Cancel, a reload or Back brings the form back.
  useEffect(() => {
    if (!params.has(WANTED_POST_PARAM) && !params.has(WANTED_WHAT_PARAM) && !params.has(WANTED_CATEGORY_PARAM)) return;
    const next = new URLSearchParams(params);
    next.delete(WANTED_POST_PARAM);
    next.delete(WANTED_WHAT_PARAM);
    next.delete(WANTED_CATEGORY_PARAM);
    setParams(next, { replace: true });
  }, [params, setParams]);
  const [editing, setEditing] = useState<WantedPost | null>(null);
  const at = origin.status === "ready" ? { lat: origin.lat, lng: origin.lng } : null;
  useAnswerLinkWithoutArea(!underAge && !!user && origin.status !== "pending" && !at); // FTU-1325: no area, use the quick list
  // DEC-443: one gate. Until the area and your posts are in, one skeleton, not three status lines that push the page down in turn.
  if (!underAge && (origin.status === "pending" || mine.isLoading)) return <DeclutterTabBones />;
  // FTU-1328: with no posts of their own yet, the list of other people's asks comes first; once they have posts, today's order.
  const noPostsYet = !mine.isError && (mine.data ?? []).length === 0;
  const nearSection = !underAge && user ? <WantedNearSection at={at} userId={user.id} where={<DeclutterMilesFrom ask={{ origin, askDevice, asked, asking, canAskAgain, deviceNote, zip }} />} /> : null; // V-225: "Miles from 70501", as Browse and Free
  return (
    <div className="space-y-6" data-wanted-hub="">
      {!underAge && <WantedIntro />}
      {underAge ? (
        <DeclutterNotice title={t("dsl.wh.underAge")} />
      ) : at ? (
        // LEAD-WANTED-POST-BUTTON (owner 2026-10-31): the same button as Selling's "Sell an item" (DeclutterHomeView
        // data-selling-sell): default Button, rounded, left-aligned in the same row, not a centered floating pill.
        <div className="flex items-center gap-3" data-wanted-post="">
          <Button type="button" className="shrink-0 rounded-full" onClick={() => setPosting(true)}>{t("dsl.wh.post")}</Button>
        </div>
      ) : (
        <DeclutterNotice title={t("dsl.wh.needArea")}>
          {/* DEC-431: a ZIP on file that did not place is not "add your ZIP"; no ZIP gets a way to the profile. */}
          <p>{origin.status === "none" && origin.zipOnFile ? t("dsl.wh.zipNotFound") : asked ? t("dsl.wh.zipThenBack") : t("dsl.wh.locOrZip")}</p>
          {deviceNote && <p className="mt-1" role="status">{deviceNote}</p>}
          {asking && <p className="mt-1" role="status">{t("dsl.wh.findingYou")}</p>}
          {(!asked || canAskAgain) && (
            // FTU-0730 / FTU-1314: after a denied or timed-out read the button comes back as "Try my location again".
            <Button type="button" variant="outline" size="sm" className="mt-2 rounded-full" onClick={askDevice}>
              {t(asked ? "dsl.wh.useLocAgain" : "dsl.wh.useLoc")}
            </Button>
          )}
          {origin.status === "none" && (origin.zipOnFile
            ? <Button type="button" variant="outline" size="sm" className="mt-2 ml-2 rounded-full" onClick={() => window.location.reload()}>{t("dsl.wh.tryAgain")}</Button>
            : <Button asChild variant="outline" size="sm" className="mt-2 ml-2 rounded-full"><Link to="/profile?tab=profile">{t("dsl.wh.addZip")}</Link></Button>)}
        </DeclutterNotice>
      )}
      {noPostsYet && nearSection}
      <section className="space-y-2" aria-labelledby="wanted-mine-title">
        <h2 id="wanted-mine-title" className="text-base font-semibold">{t("dsl.wh.mine")}</h2>
        {mine.isError ? (
          <ErrorState variant="inline" title={t("dsl.wh.mineErr")} body={declutterErrorMessage(mine.error)} onRetry={() => void mine.refetch()} />
        ) : (mine.data ?? []).length === 0 ? (
          <DeclutterEmptyCard icon={Search} title={t("dsl.wh.mineNone")} data-wanted-mine-empty="">
            {t("dsl.wh.mineNoneBody")} {t("dsl.wh.mineNoneExample")}
          </DeclutterEmptyCard>
        ) : (
          <ul className="grid items-start gap-3 lg:grid-cols-2 xl:grid-cols-3" data-wanted-mine-list="">
            {(mine.data ?? []).map((w) => <WantedRow key={w.id} post={w} userId={user?.id ?? null} onEdit={setEditing} />)}
          </ul>
        )}
      </section>
      {/* Q2267: other members' open posts near you that you can answer with one of your listings. */}
      {!noPostsYet && nearSection}
      {user && (at || editing) && <WantedFormSheet key={editing?.id ?? "new"} open={posting || !!editing} editing={editing} at={at} userId={user.id} prefill={editing ? null : prefill} onClose={() => { setPosting(false); setEditing(null); }} where={wantedWhereWords(origin.status === "ready" ? origin.source : null)} />}
    </div>
  );
}
