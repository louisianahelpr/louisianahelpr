/**
 * Manager mode phase 3 (owner 11-01, "Manage my Declutter for me"): every manager card on Selling, one lazy chunk.
 *   - the seller with no manager: "Get help selling" -> pick a member, the parts on/off, % or flat $, a split preview;
 *   - the seller with an offer out or a manager: "Managed by Dana" with Change parts and End;
 *   - the manager with an offer: Accept / Decline;
 *   - the manager with an active grant: the "Managing" switcher (Mine | Kaci's) and Kaci's listings, offers and sales,
 *     plus "Add your bank to get your share" until their own payout account is ready.
 * Green primary on the right; one-line labels; a NextStep line on each card with a step. The server has no offer
 * deadline, so the NextStep lines carry no "by" (none is invented). Loaded only while declutter_manager is on
 * (ManagerPanelGate).
 */
import { plainAmount } from "@/lib/moneyInput";
import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import { shareNative } from "@/lib/nativeShare";
import { getPublicSiteUrl } from "@/lib/authRedirects";
import { ErrorState } from "@/components/ui/ErrorState";
import { Skeleton } from "@/components/ui/skeleton";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { SectionSearchRow } from "@/components/sections/SectionSearchRow";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { formatName } from "@/lib/utils";
import { NextStep } from "@/components/ui/NextStep";
import { formatPrice } from "@/lib/declutter/distance";
import { userFacingError } from "@/lib/userFacingError";
import { useStripeConnectStatus } from "@/hooks/useStripeConnectStatus";
import { usePayoutSetupBlock } from "@/hooks/usePayoutSetupPaused";
import { PayoutSetupPausedNotice } from "@/components/payouts/PayoutSetupPausedNotice";
import { GetHelpSellingSheet, useGetHelpLine } from "./SellItForMe";
import { ManagerActForSeller } from "./ManagerActForSeller";
import { ConfirmSheet } from "./DeclutterConfirmSheet";
import UserAvatar from "@/components/UserAvatar";
import { getLang, t } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclSell";
import "@/lib/i18n/enSellForm";
import {
  answerManageOffer, endManaging, respondByWords, fetchManagedOverview, grantParts, offerToManage, searchMembers,
  setManagerParts, splitOf, useMyManagerGrants, useOrderManagerShares,
  type ManagerGrant, type ManagerPart, type ManagerParts, type MemberHit, type ShareType,
} from "@/lib/declutter/managerMode";
import { MANAGER_PART_WORDS, shareLine, splitLine } from "./managerWords";
import { MyShares, OwedShares, owedBySeller } from "./ManagerShares";

/**
 * FTU-1179 / DEC-516 (fix queue 12-03): the parts a new grant can offer. Prices and Pickups have no screen for the
 * manager yet (only respond_offer, answer_question and submit_for_approval are wired, in ManagerActForSeller), so a
 * new offer does not ask for them. The server's parts are unchanged, so:
 * - every summary lists EVERY part a grant holds (ALL_PARTS), and "Change parts" draws a box for an older grant's
 *   Prices or Pickups so the seller can see it and take it away (FTU-1179 review);
 * - "list" is labelled with what the APP lets the manager do today: send the seller's drafts to her for an OK
 *   (FTU-1179 second review). The manager has no screen yet to write, edit, pause or take down a listing, so the
 *   label promises none of that, on her side or the manager's.
 */
const OFFERED_PARTS: ManagerPart[] = ["list", "offers", "messages"];
const ALL_PARTS: ManagerPart[] = ["list", "prices", "offers", "messages", "pickups"];
const partLabel = (p: ManagerPart) => (p === "list" ? t("dsl.mgr.partSendDrafts") : MANAGER_PART_WORDS[p]());
const managerPartLabel = (p: ManagerPart, seller: string) =>
  (p === "list" ? t("dsl.mgr.partSendDraftsForManager", { seller }) : MANAGER_PART_WORDS[p]());
const heldParts = (g: ManagerGrant) => ALL_PARTS.filter((p) => g[`can_${p}` as const]);
const NO_PARTS: ManagerParts = { list: false, prices: false, offers: false, messages: false, pickups: false };
/** The preview's example sale. */
const EXAMPLE_CENTS = 4000;
const GRANTS_KEY = ["declutter-manager-grants"] as const;

const card = "rounded-[20px] border border-border bg-card p-4";

function firstName(full: string): string {
  return full.trim().split(/\s+/)[0] || full;
}

function PartsPicker({ id, value, onChange, parts = OFFERED_PARTS }: {
  id: string; value: ManagerParts; onChange: (p: ManagerParts) => void; parts?: ManagerPart[];
}) {
  return (
    <fieldset className="space-y-1" data-manager-parts={id}>
      <legend className="text-ds-13 font-medium">{t("dsl.mgr.whatHandle")}</legend>
      {parts.map((p) => (
        <label key={p} className="flex min-h-11 items-center gap-3 text-ds-15">
          <Checkbox checked={value[p]} onCheckedChange={(c) => onChange({ ...value, [p]: c === true })} />
          {partLabel(p)}
        </label>
      ))}
    </fieldset>
  );
}

/** The seller asks one member to manage her Declutter. */
function GrantSetup({ startOpen = false, onDone }: { startOpen?: boolean; onDone?: () => void }) {
  const qc = useQueryClient();
  const [open, setOpenState] = useState(startOpen);
  // FTU-0843: opened from the Get help selling sheet, closing the form closes that sheet too.
  const setOpen = (o: boolean) => { setOpenState(o); if (!o) onDone?.(); };
  const [helpOpen, setHelpOpen] = useState(false);
  const helpLine = useGetHelpLine();
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<MemberHit | null>(null);
  const [parts, setParts] = useState<ManagerParts>({ ...NO_PARTS, list: true, messages: true });
  const [type, setType] = useState<ShareType>("percent");
  const [value, setValue] = useState("20");
  const [confirming, setConfirming] = useState(false);
  const hits = useQuery({
    queryKey: ["declutter-manager-member-search", query.trim()],
    queryFn: () => searchMembers(query),
    enabled: open && !picked && query.trim().length >= 2,
    staleTime: 30_000,
  });
  const num = Number(plainAmount(value) ?? NaN);
  const shareValue = type === "percent" ? Math.round(num) : Math.round(num * 100);
  const valueOk = Number.isFinite(num) && num > 0 && (type === "percent" ? shareValue >= 1 && shareValue <= 100 : shareValue >= 1);
  const anyPart = OFFERED_PARTS.some((p) => parts[p]);
  const name = picked ? firstName(picked.full_name) : t("dsl.mgr.them");
  const split = splitOf(EXAMPLE_CENTS, { type, value: valueOk ? shareValue : 0 });
  const send = useMutation({
    mutationFn: () => offerToManage(picked!.user_id, type, shareValue, parts),
    onSuccess: () => { toast(t("dsl.mgr.asked", { name })); setConfirming(false); setOpen(false); void qc.invalidateQueries({ queryKey: GRANTS_KEY }); },
    onError: (e: unknown) => toast(userFacingError(e, t("dsl.mgr.sendFailed"))),
  });

  if (!open) {
    if (startOpen) return null;
    return (
      <section className={card} data-manager-setup="closed">
        <div className="flex flex-wrap items-center gap-3">
          <p className="min-w-[12rem] flex-1 text-ds-13 text-muted-foreground">{helpLine}</p>
          {/* Walk 3 DS3-7: an outlined sm button, so it never outweighs the empty card's "Sell an item" (sm) above it. */}
          <Button variant="outline" size="sm" className="rounded-full" data-manager-ask="" onClick={() => setHelpOpen(true)}>{t("sf.hl.title")}</Button>
        </div>
        <GetHelpSellingSheet open={helpOpen} onOpenChange={setHelpOpen} />
      </section>
    );
  }

  return (
    <section className={card} aria-labelledby="manager-setup-title" data-manager-setup="open">
      <h2 id="manager-setup-title" className="text-base font-semibold">{t("dsl.mgr.title")}</h2>
      <p className="text-ds-13 text-muted-foreground">{t("dsl.mgr.promoLine")}</p>
      <NextStep className="mt-1" value={{ who: "you", text: picked ? t("dsl.mgr.stepChoose") : t("dsl.mgr.stepPick") }} />
      <form className="mt-3 space-y-4" onSubmit={(e) => { e.preventDefault(); if (picked && anyPart && valueOk) setConfirming(true); }}>
        {picked ? (
          <div className="flex items-center gap-3" data-manager-picked={picked.user_id}>
            {/* DEC-524: the photo the search already returns, so two members with one name can be told apart. */}
            <UserAvatar userId={picked.user_id} src={picked.avatar_url} name={picked.full_name} pixelSize={40} className="h-10 w-10 shrink-0" aria-hidden data-manager-picked-photo="" />
            <p className="flex-1 text-ds-15 font-medium">{formatName(picked.full_name, t("dsl.mgr.aMember"))}</p>
            <Button type="button" variant="outline" className="rounded-full" onClick={() => setPicked(null)}>{t("dsl.mgr.change")}</Button>
          </div>
        ) : (
          <div>
            {/* The shared search row (its ✕ clears the box; searchFieldsAllChecked presses it), named for this picker. */}
            <p className="mb-1 block text-ds-13 font-medium" aria-hidden>{t("dsl.mgr.memberName")}</p>
            <SectionSearchRow value={query} onChange={setQuery} placeholder={t("dsl.mgr.searchByName")} searchLabel={t("dsl.mgr.memberName")} pinned />
            {hits.data && hits.data.length > 0 && (
              <ul className="mt-2 divide-y divide-border rounded-xl border border-border" aria-label={t("dsl.mgr.members")}>
                {hits.data.map((m) => (
                  <li key={m.user_id}>
                    <Button type="button" variant="ghost" className="w-full justify-start gap-3 px-3 text-left text-ds-15 font-normal" onClick={() => setPicked(m)} data-member-hit={m.user_id}>
                      <UserAvatar userId={m.user_id} src={m.avatar_url} name={m.full_name} pixelSize={32} className="h-8 w-8 shrink-0" aria-hidden data-member-hit-photo="" />
                      {formatName(m.full_name, t("dsl.mgr.aMember"))}
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            {/* The shared search copy offers an email box this picker has not got, so it says its own line. */}
            {hits.isError && <p className="mt-2 text-ds-13 text-muted-foreground" role="status">{t("dsl.mgr.searchBusy")}</p>}
            {hits.data && hits.data.length === 0 && query.trim().length >= 2 && (
              <p className="mt-2 text-ds-13 text-muted-foreground">{t("dsl.mgr.noMember")}</p>
            )}
            {/* FTUD-97: a friend who isn't a member yet is not a dead end: send them the sign-up link, then pick them. */}
            <p className="mt-2 text-ds-13 text-foreground" data-manager-invite="">
              {t("dsl.mgr.notMember")}{" "}
              <InlineTextButton className="text-ds-13 font-semibold text-[hsl(var(--sage-ink))]" data-manager-invite-send=""
                onClick={() => void shareNative({ title: t("dsl.mgr.inviteTitle"), text: t("dsl.mgr.inviteText"), url: `${getPublicSiteUrl()}/signup` })}>
                {t("dsl.mgr.invite")}
              </InlineTextButton>
            </p>
          </div>
        )}
        <PartsPicker id="setup" value={parts} onChange={setParts} />
        <fieldset>
          <legend className="text-ds-13 font-medium">{t("dsl.mgr.theirShare")}</legend>
          <div className="mt-1 flex flex-wrap items-center gap-2" role="radiogroup" aria-label={t("dsl.mgr.shareType")}>
            {(["percent", "flat"] as ShareType[]).map((st) => (
              <Button key={st} type="button" role="radio" aria-checked={type === st} variant={type === st ? "default" : "outline"} className="rounded-full"
                onClick={() => { setType(st); setValue(st === "percent" ? "20" : "5"); }}>
                {st === "percent" ? t("dsl.mgr.pctOption") : t("dsl.mgr.flatOption")}
              </Button>
            ))}
            <label htmlFor="manager-share" className="sr-only">{type === "percent" ? t("dsl.mgr.pctLabel") : t("dsl.mgr.flatLabel")}</label>
            <Input id="manager-share" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} className="w-24" />
          </div>
          {/* The preview: what one $40 sale pays each person. */}
          <p className="mt-2 text-ds-14" data-manager-split-preview="">{splitLine(EXAMPLE_CENTS, split.manager, name)}</p>
        </fieldset>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" className="rounded-full" onClick={() => setOpen(false)}>{t("dsl.mgr.cancel")}</Button>
          <Button type="submit" className="rounded-full" disabled={!picked || !anyPart || !valueOk || send.isPending}>{t("dsl.mgr.confirmSend")}</Button>
        </div>
      </form>
      {/* DEC-524: one more look, with the photo, before a member gets the power to answer and sell for her. */}
      <ConfirmSheet open={confirming && !!picked} pending={send.isPending} onConfirm={() => send.mutate()} onClose={() => setConfirming(false)}
        title={t("dsl.mgr.confirmTitle", { name: formatName(picked?.full_name, t("dsl.mgr.aMember")) })}
        confirmLabel={t("dsl.mgr.confirmSend")} cancelLabel={t("dsl.mgr.confirmBack")} testId="manager-confirm">
        <span className="flex items-center gap-3" data-manager-confirm-who={picked?.user_id}>
          {picked && <UserAvatar userId={picked.user_id} src={picked.avatar_url} name={picked.full_name} pixelSize={56} className="h-14 w-14 shrink-0" aria-hidden data-manager-confirm-photo="" />}
          <span>{t("dsl.mgr.confirmBody", { parts: OFFERED_PARTS.filter((p) => parts[p]).map(partLabel).join(", ") })}</span>
        </span>
      </ConfirmSheet>
    </section>
  );
}

/**
 * FTU-1181 (fix queue 12-03): the seller's line follows the parts she turned on. The manager never posts a listing
 * (approveFirst), but with Offers on they accept or decline for her, and with Messages on they answer buyers.
 */
export function managedByWords(g: Pick<ManagerGrant, "manager_first_name" | "can_offers" | "can_messages">): string {
  const name = g.manager_first_name;
  return [t("dsl.mgr.approveFirst", { name }), g.can_offers && t("dsl.mgr.canOffers", { name }), g.can_messages && t("dsl.mgr.canMessages", { name })]
    .filter(Boolean).join(" ");
}

/** The seller's card while an offer is out or a manager is active. */
function ManagedBy({ g }: { g: ManagerGrant }) {
  const qc = useQueryClient();
  const [editing, setEditing] = useState(false);
  // DEC-562: End access and Take back ask first; getting access back means a new offer and a new yes.
  const [ending, setEnding] = useState(false);
  const [parts, setParts] = useState<ManagerParts>(grantParts(g));
  const name = g.manager_first_name;
  const refresh = () => void qc.invalidateQueries({ queryKey: GRANTS_KEY });
  const save = useMutation({
    mutationFn: () => setManagerParts(g.id, parts),
    onSuccess: () => { toast(t("dsl.mgr.saved")); setEditing(false); refresh(); },
    onError: (e: unknown) => toast(userFacingError(e, t("dsl.mgr.saveFailed"))),
  });
  const end = useMutation({
    mutationFn: () => endManaging(g.id),
    onSuccess: () => { toast(g.status === "offered" ? t("dsl.mgr.offerTakenBack") : t("dsl.mgr.ended", { name })); setEnding(false); refresh(); },
    onError: (e: unknown) => { setEnding(false); toast(userFacingError(e, t("dsl.mgr.doFailed"))); },
  });
  const on = heldParts(g).map(partLabel);
  // An older grant's Prices or Pickups gets a box too, so it can be seen and unticked.
  const boxes = ALL_PARTS.filter((p) => OFFERED_PARTS.includes(p) || g[`can_${p}` as const]);
  const offered = g.status === "offered";
  return (
    <section className={card} aria-labelledby="managed-by-title" data-manager-managed-by={g.status}>
      <h2 id="managed-by-title" className="text-base font-semibold">{offered ? t("dsl.mgr.askedToHelp", { name }) : t("dsl.mgr.managedBy", { name })}</h2>
      <NextStep className="mt-1" value={offered
        ? { who: "them", text: t("dsl.mgr.waitingOn", { name }) }
        : { who: "info", text: managedByWords(g) }} />
      <p className="mt-2 text-ds-14 text-muted-foreground">{shareLine(g)} · {on.join(", ")}</p>
      {editing ? (
        <form className="mt-3 space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          <PartsPicker id="change" value={parts} onChange={setParts} parts={boxes} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" className="rounded-full" onClick={() => { setParts(grantParts(g)); setEditing(false); }}>{t("dsl.mgr.cancel")}</Button>
            <Button type="submit" className="rounded-full" disabled={!boxes.some((p) => parts[p]) || save.isPending}>{t("dsl.mgr.save")}</Button>
          </div>
        </form>
      ) : (
        <div className="mt-3 flex flex-wrap justify-end gap-2">
          <Button variant="outline" className="rounded-full" disabled={end.isPending} onClick={() => setEnding(true)} data-manager-end="">
            {offered ? t("dsl.mgr.takeBack") : t("dsl.mgr.endAccess")}
          </Button>
          <Button className="rounded-full" onClick={() => setEditing(true)}>{t("dsl.mgr.changeParts", { name })}</Button>
        </div>
      )}
      <ConfirmSheet open={ending} pending={end.isPending} onConfirm={() => end.mutate()} onClose={() => setEnding(false)}
        title={offered ? t("dsl.mgr.takeBackTitle", { name }) : t("dsl.mgr.endTitle", { name })}
        confirmLabel={offered ? t("dsl.mgr.takeBack") : t("dsl.mgr.endAccess")} cancelLabel={t("dsl.mgr.confirmBack")}
        testId="manager-end-confirm" plain>
        {offered ? t("dsl.mgr.takeBackBody", { name }) : t("dsl.mgr.endBody", { name })}
      </ConfirmSheet>
    </section>
  );
}

/** The manager's offer card. */
function OfferCard({ g }: { g: ManagerGrant }) {
  const qc = useQueryClient();
  const answer = useMutation({
    mutationFn: (accept: boolean) => answerManageOffer(g.id, accept),
    onSuccess: (r) => { toast(r === "active" ? t("dsl.mgr.managingFor", { seller: g.seller_first_name }) : t("dsl.mgr.declined")); void qc.invalidateQueries({ queryKey: GRANTS_KEY }); },
    onError: (e: unknown) => toast(userFacingError(e, t("dsl.mgr.answerFailed"))),
  });
  const on = heldParts(g).map((p) => managerPartLabel(p, g.seller_first_name));
  return (
    <section className={card} aria-labelledby={`offer-${g.id}`} data-manager-offer={g.id}>
      <h2 id={`offer-${g.id}`} className="text-base font-semibold">{t("dsl.mgr.askedYou", { seller: g.seller_first_name })}</h2>
      <NextStep className="mt-1" value={{ who: "you", text: t("dsl.mgr.acceptOrDecline") }} />
      <p className="mt-2 text-ds-14">{t("dsl.mgr.youGet", { share: shareLine(g), seller: g.seller_first_name })}</p>
      <p className="mt-1 text-ds-13 text-muted-foreground">{t("dsl.mgr.youHandle", { parts: on.join(", ") })}</p>
      <div className="mt-3 flex flex-wrap justify-end gap-2">
        <Button variant="outline" className="rounded-full" disabled={answer.isPending} onClick={() => answer.mutate(false)}>{t("dsl.mgr.decline")}</Button>
        <Button className="rounded-full" disabled={answer.isPending} onClick={() => answer.mutate(true)}>{t("dsl.mgr.accept")}</Button>
      </div>
    </section>
  );
}

/** "Add your bank to get your share", shown to an active manager until their own payout account is ready. */
function ManagerPayoutPrompt() {
  const block = usePayoutSetupBlock();
  const { payoutPrompt } = useStripeConnectStatus();
  if (payoutPrompt.kind !== "setup") return null;
  if (block === "paused") return <PayoutSetupPausedNotice />;
  // DEC-273: only once the server says money is owed to them (a share recorded; payout_setup_hire_allowed counts
  // manager shares from 20261203154639), the same rule SellerPayoutPrompt uses. Before that, setup would be refused,
  // and the needs_hire notice's "once you're hired" words are wrong for a manager, so nothing shows.
  if (block === "needs_hire") return null;
  // FTU-1437: the manager already gave Stripe everything; nothing to press.
  if (payoutPrompt.checking) return <p role="status" className="mt-3 rounded-2xl bg-muted/50 p-3 text-ds-13" data-manager-payout-prompt="checking">{t("dsl.mgr.payoutChecking")}</p>;
  return (
    <div className="mt-3 rounded-2xl bg-muted/50 p-3" data-manager-payout-prompt="">
      <NextStep value={{ who: "you", text: t("dsl.mgr.payoutStep") }} />
      <div className="mt-2 flex justify-end">
        <Button asChild className="rounded-full"><Link to="/profile?tab=payment">{t("dsl.mgr.payoutButton")}</Link></Button>
      </div>
    </div>
  );
}

/** The manager's switcher: their own Selling, or the seller's. */
function Managing({ g }: { g: ManagerGrant }) {
  const [view, setView] = useState<"mine" | "theirs">("mine");
  const ov = useQuery({
    queryKey: ["declutter-managed-overview", g.seller_id],
    queryFn: () => fetchManagedOverview(g.seller_id),
    enabled: view === "theirs",
  });
  const o = ov.data;
  // DEC-531: the manager can step down (declutter_manager_end takes the manager as caller).
  const qc = useQueryClient();
  const [stopping, setStopping] = useState(false);
  const stop = useMutation({
    mutationFn: () => endManaging(g.id),
    onSuccess: () => { toast(t("dsl.mgr.stopped", { seller: g.seller_first_name })); setStopping(false); void qc.invalidateQueries({ queryKey: GRANTS_KEY }); },
    onError: (e: unknown) => toast(userFacingError(e, t("dsl.mgr.doFailed"))),
  });
  const waitingOffers = o?.offers.filter((x) => x.awaiting === "seller").length ?? 0;
  const openQuestions = o?.questions.filter((x) => !x.answer).length ?? 0;
  return (
    <section className={card} aria-labelledby={`managing-${g.id}`} data-manager-managing={g.seller_id}>
      <h2 id={`managing-${g.id}`} className="text-base font-semibold">{t("dsl.mgr.managing")}</h2>
      <SegmentedControl className="mt-2" semantics="tab" ariaLabel={t("dsl.mgr.whose")} value={view} onChange={setView}
        options={[{ value: "mine", label: t("dsl.mgr.mine") }, { value: "theirs", label: t("dsl.mgr.theirs", { seller: g.seller_first_name }) }]} />
      {view === "mine" ? (
        <MyShares g={g} />
      ) : !o ? (
        ov.isError ? (
          // A failed read is an error screen (reported, with a retry), not plain text (errorSurfacesReport, Builder 187).
          <ErrorState variant="inline" title={t("dsl.mgr.loadFailed")} body={userFacingError(ov.error, t("dsl.mgr.tryMoment"))} onRetry={() => void ov.refetch()} />
        ) : (
          <div className="mt-3 space-y-2" role="status" aria-label={t("dsl.mgr.loading")} data-managed-loading="">
            <Skeleton className="h-4 w-3/5" />
            <Skeleton className="h-4 w-2/5" />
          </div>
        )
      ) : (
        <div className="mt-3 space-y-2" data-managed-overview="">
          <NextStep value={waitingOffers > 0
            ? { who: "you", text: waitingOffers === 1 ? t("dsl.mgr.answerOffers1", { seller: g.seller_first_name }) : t("dsl.mgr.answerOffersN", { n: waitingOffers, seller: g.seller_first_name }),
                by: o.offers.find((x) => x.awaiting === "seller")?.respond_by
                  ? respondByWords(o.offers.find((x) => x.awaiting === "seller")!.respond_by, getLang())
                  : null }
            : openQuestions > 0
              ? { who: "you", text: openQuestions === 1 ? t("dsl.mgr.answerQs1", { seller: g.seller_first_name }) : t("dsl.mgr.answerQsN", { n: openQuestions, seller: g.seller_first_name }) }
              : { who: "info", text: t("dsl.mgr.nothingWaiting", { seller: g.seller_first_name }) }} />
          <ManagerActForSeller g={g} o={o} refresh={() => void ov.refetch()} />
          <ul className="divide-y divide-border">
            {o.items.map((i) => (
              <li key={i.id} className="flex items-center gap-3 py-2" data-managed-item={i.id}>
                <span className="min-w-0 flex-1 truncate text-ds-15">{i.title}</span>
                <span className="text-ds-13 text-muted-foreground">{i.price_cents === 0 ? t("dsl.mgr.free") : formatPrice(i.price_cents)}</span>
              </li>
            ))}
            {o.items.length === 0 && <li className="py-2 text-ds-14 text-muted-foreground">{t("dsl.mgr.noListings")}</li>}
          </ul>
        </div>
      )}
      <ManagerPayoutPrompt />
      <div className="mt-3 flex justify-end">
        <Button variant="outline" className="rounded-full" data-manager-stop="" onClick={() => setStopping(true)}>{t("dsl.mgr.stop")}</Button>
      </div>
      <ConfirmSheet open={stopping} pending={stop.isPending} onConfirm={() => stop.mutate()} onClose={() => setStopping(false)}
        title={t("dsl.mgr.stopTitle", { seller: g.seller_first_name })} confirmLabel={t("dsl.mgr.stop")} cancelLabel={t("dsl.mgr.confirmBack")}
        testId="manager-stop-confirm" plain>
        {t("dsl.mgr.stopBody")}
      </ConfirmSheet>
    </section>
  );
}

/**
 * Audit 11-10 F399: Selling draws the panel in two places. `only="status"` (top of the tab) is what is live: offers
 * to answer, sellers being managed, and the seller's own "Managed by". `only="setup"` (after the to-dos and lists)
 * is the "Get help selling" ask, a promo until it is used. Without `only`, both, in that order.
 * `startOpen` (FTU-0843): inside the Get help selling sheet, straight to the friend form. The sheet is never left blank:
 * a loading or failed read says so, and a seller who already has someone sees that card.
 */
export default function ManagerPanel({ only, startOpen, onDone }: { only?: "status" | "setup"; startOpen?: boolean; onDone?: () => void }) {
  const { data: grants, isError, refetch } = useMyManagerGrants();
  // DEC-532: shares are read only for a member who has a manager grant that is over (no request for everyone else).
  const endedAsManager = (grants ?? []).some((g) => g.role === "manager" && g.status !== "active" && g.status !== "offered");
  const shares = useOrderManagerShares(endedAsManager);
  if (!grants) {
    if (!startOpen) return null;
    return isError
      ? <ErrorState variant="inline" title={t("gh.friendLoadFailed")} onRetry={() => void refetch()} />
      : <Skeleton className="h-40 w-full rounded-2xl" />;
  }
  const open = grants.filter((g) => g.status === "offered" || g.status === "active");
  const mineAsSeller = open.find((g) => g.role === "seller");
  const offers = open.filter((g) => g.role === "manager" && g.status === "offered");
  const managing = open.filter((g) => g.role === "manager" && g.status === "active");
  const status = only !== "setup";
  // DEC-532: shares still owed to a manager whose grant is over.
  const owed = status ? owedBySeller(grants, shares.data) : [];
  const managedBy = mineAsSeller && (status || startOpen) ? mineAsSeller : null;
  const setup = only !== "status";
  // Nothing at all rather than an empty box (Selling's column is a flex gap, so an empty child still takes a gap).
  if (!(setup && !mineAsSeller) && !managedBy && !(status && (offers.length || managing.length || owed.length))) return null;
  return (
    <div className="space-y-4" data-manager-panel={only ?? ""}>
      {status && offers.map((g) => <OfferCard key={g.id} g={g} />)}
      {status && managing.map((g) => <Managing key={g.id} g={g} />)}
      {owed.length > 0 && <OwedShares groups={owed} footer={<ManagerPayoutPrompt />} />}
      {managedBy && <ManagedBy g={managedBy} />}
      {setup && !mineAsSeller && <GrantSetup startOpen={startOpen} onDone={onDone} />}
    </div>
  );
}
