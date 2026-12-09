/**
 * Manager mode phase 3 (owner 11-01, "Manage my Declutter for me"): every manager card on Selling, one lazy chunk.
 *   - the seller with no manager: "Get help selling" -> pick a member, the parts on/off, % or flat $, a split preview;
 *   - the seller with an offer out or a manager: "Managed by Dana" with Change parts and End;
 *   - the manager with an offer: Accept / Decline;
 *   - the manager with an active grant: the "Managing" switcher (Mine | Kaci's) and Kaci's listings, offers and sales,
 *     plus "Set up payouts to get your share" until their own payout account is ready.
 * Green primary on the right; one-line labels; a NextStep line on each card with a step. The server has no offer
 * deadline, so the NextStep lines carry no "by" (none is invented). Loaded only while declutter_manager is on
 * (ManagerPanelGate).
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/ErrorState";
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
import { ManagerActForSeller } from "./ManagerActForSeller";
import { ConfirmSheet } from "./DeclutterConfirmSheet";
import UserAvatar from "@/components/UserAvatar";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclSell";
import {
  MANAGER_PART_LABELS, answerManageOffer, endManaging, fetchManagedOverview, grantParts, offerToManage, searchMembers,
  setManagerParts, shareWords, splitOf, splitWords, useMyManagerGrants, useOrderManagerShares,
  type ManagerGrant, type ManagerPart, type ManagerParts, type MemberHit, type ShareType,
} from "@/lib/declutter/managerMode";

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
const partLabel = (p: ManagerPart) => (p === "list" ? t("dsl.mgr.partSendDrafts") : MANAGER_PART_LABELS[p]);
const managerPartLabel = (p: ManagerPart, seller: string) =>
  (p === "list" ? t("dsl.mgr.partSendDraftsForManager", { seller }) : MANAGER_PART_LABELS[p]);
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
      <legend className="text-ds-13 font-medium">What they handle</legend>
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
function GrantSetup() {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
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
  const num = Number(value);
  const shareValue = type === "percent" ? Math.round(num) : Math.round(num * 100);
  const valueOk = Number.isFinite(num) && num > 0 && (type === "percent" ? shareValue >= 1 && shareValue <= 100 : shareValue >= 1);
  const anyPart = OFFERED_PARTS.some((p) => parts[p]);
  const name = picked ? firstName(picked.full_name) : "them";
  const split = splitOf(EXAMPLE_CENTS, { type, value: valueOk ? shareValue : 0 });
  const send = useMutation({
    mutationFn: () => offerToManage(picked!.user_id, type, shareValue, parts),
    onSuccess: () => { toast(`Asked ${name}.`); setConfirming(false); setOpen(false); void qc.invalidateQueries({ queryKey: GRANTS_KEY }); },
    onError: (e: unknown) => toast(userFacingError(e, "We couldn't send that. Try again.")),
  });

  if (!open) {
    return (
      <section className={card} data-manager-setup="closed">
        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-[12rem] flex-1">
            <h2 className="text-base font-semibold">Let a friend sell for you</h2>
            <p className="text-ds-13 text-muted-foreground">{t("dsl.mgr.promoLine")}</p>
          </div>
          {/* Walk 3 DS3-7: an outlined sm button, so it never outweighs the empty card's "Sell an item" (sm) above it. */}
          <Button variant="outline" size="sm" className="rounded-full" data-manager-ask="" onClick={() => setOpen(true)}>Ask someone</Button>
        </div>
      </section>
    );
  }

  return (
    <section className={card} aria-labelledby="manager-setup-title" data-manager-setup="open">
      <h2 id="manager-setup-title" className="text-base font-semibold">Let a friend sell for you</h2>
      <NextStep className="mt-1" value={{ who: "you", text: picked ? "Choose what they handle and their share" : "Pick who helps you" }} />
      <form className="mt-3 space-y-4" onSubmit={(e) => { e.preventDefault(); if (picked && anyPart && valueOk) setConfirming(true); }}>
        {picked ? (
          <div className="flex items-center gap-3" data-manager-picked={picked.user_id}>
            {/* DEC-524: the photo the search already returns, so two members with one name can be told apart. */}
            <UserAvatar userId={picked.user_id} src={picked.avatar_url} name={picked.full_name} pixelSize={40} className="h-10 w-10 shrink-0" aria-hidden data-manager-picked-photo="" />
            <p className="flex-1 text-ds-15 font-medium">{formatName(picked.full_name, "A member")}</p>
            <Button type="button" variant="outline" className="rounded-full" onClick={() => setPicked(null)}>Change</Button>
          </div>
        ) : (
          <div>
            {/* The shared search row (its ✕ clears the box; searchFieldsAllChecked presses it), named for this picker. */}
            <p className="mb-1 block text-ds-13 font-medium" aria-hidden>Member's name</p>
            <SectionSearchRow value={query} onChange={setQuery} placeholder="Search by name" searchLabel="Member's name" pinned />
            {hits.data && hits.data.length > 0 && (
              <ul className="mt-2 divide-y divide-border rounded-xl border border-border" aria-label="Members">
                {hits.data.map((m) => (
                  <li key={m.user_id}>
                    <Button type="button" variant="ghost" className="w-full justify-start gap-3 px-3 text-left text-ds-15 font-normal" onClick={() => setPicked(m)} data-member-hit={m.user_id}>
                      <UserAvatar userId={m.user_id} src={m.avatar_url} name={m.full_name} pixelSize={32} className="h-8 w-8 shrink-0" aria-hidden data-member-hit-photo="" />
                      {formatName(m.full_name, "A member")}
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            {/* The shared search copy offers an email box this picker has not got, so it says its own line. */}
            {hits.isError && <p className="mt-2 text-ds-13 text-muted-foreground" role="status">Search is busy. Try again in a minute.</p>}
            {hits.data && hits.data.length === 0 && query.trim().length >= 2 && (
              <p className="mt-2 text-ds-13 text-muted-foreground">No member by that name.</p>
            )}
          </div>
        )}
        <PartsPicker id="setup" value={parts} onChange={setParts} />
        <fieldset>
          <legend className="text-ds-13 font-medium">Their share</legend>
          <div className="mt-1 flex flex-wrap items-center gap-2" role="radiogroup" aria-label="Share type">
            {(["percent", "flat"] as ShareType[]).map((t) => (
              <Button key={t} type="button" role="radio" aria-checked={type === t} variant={type === t ? "default" : "outline"} className="rounded-full"
                onClick={() => { setType(t); setValue(t === "percent" ? "20" : "5"); }}>
                {t === "percent" ? "% of each sale" : "$ per item"}
              </Button>
            ))}
            <label htmlFor="manager-share" className="sr-only">{type === "percent" ? "Percent" : "Dollars per item"}</label>
            <Input id="manager-share" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} className="w-24" />
          </div>
          {/* The preview: what one $40 sale pays each person. */}
          <p className="mt-2 text-ds-14" data-manager-split-preview="">{splitWords(EXAMPLE_CENTS, split.manager, picked ? name : "them")}</p>
        </fieldset>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" className="rounded-full" onClick={() => setOpen(false)}>Cancel</Button>
          <Button type="submit" className="rounded-full" disabled={!picked || !anyPart || !valueOk || send.isPending}>Send offer</Button>
        </div>
      </form>
      {/* DEC-524: one more look, with the photo, before a member gets the power to answer and sell for her. */}
      <ConfirmSheet open={confirming && !!picked} pending={send.isPending} onConfirm={() => send.mutate()} onClose={() => setConfirming(false)}
        title={t("dsl.mgr.confirmTitle", { name: formatName(picked?.full_name, "A member") })}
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
  const [parts, setParts] = useState<ManagerParts>(grantParts(g));
  const name = g.manager_first_name;
  const refresh = () => void qc.invalidateQueries({ queryKey: GRANTS_KEY });
  const save = useMutation({
    mutationFn: () => setManagerParts(g.id, parts),
    onSuccess: () => { toast("Saved."); setEditing(false); refresh(); },
    onError: (e: unknown) => toast(userFacingError(e, "We couldn't save that. Try again.")),
  });
  const end = useMutation({
    mutationFn: () => endManaging(g.id),
    onSuccess: () => { toast(g.status === "offered" ? "Offer taken back." : `${name} can't manage your Declutter now.`); refresh(); },
    onError: (e: unknown) => toast(userFacingError(e, "We couldn't do that. Try again.")),
  });
  const on = heldParts(g).map(partLabel);
  // An older grant's Prices or Pickups gets a box too, so it can be seen and unticked.
  const boxes = ALL_PARTS.filter((p) => OFFERED_PARTS.includes(p) || g[`can_${p}` as const]);
  const offered = g.status === "offered";
  return (
    <section className={card} aria-labelledby="managed-by-title" data-manager-managed-by={g.status}>
      <h2 id="managed-by-title" className="text-base font-semibold">{offered ? `Asked ${name} to help` : `Managed by ${name}`}</h2>
      <NextStep className="mt-1" value={offered
        ? { who: "them", text: `Waiting on ${name} to accept` }
        : { who: "info", text: managedByWords(g) }} />
      <p className="mt-2 text-ds-14 text-muted-foreground">{shareWords(g)} · {on.join(", ")}</p>
      {editing ? (
        <form className="mt-3 space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          <PartsPicker id="change" value={parts} onChange={setParts} parts={boxes} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" className="rounded-full" onClick={() => { setParts(grantParts(g)); setEditing(false); }}>Cancel</Button>
            <Button type="submit" className="rounded-full" disabled={!boxes.some((p) => parts[p]) || save.isPending}>Save</Button>
          </div>
        </form>
      ) : (
        <div className="mt-3 flex flex-wrap justify-end gap-2">
          <Button variant="outline" className="rounded-full" disabled={end.isPending} onClick={() => end.mutate()}>
            {offered ? "Take back" : "End access"}
          </Button>
          <Button className="rounded-full" onClick={() => setEditing(true)}>Change parts</Button>
        </div>
      )}
    </section>
  );
}

/** The manager's offer card. */
function OfferCard({ g }: { g: ManagerGrant }) {
  const qc = useQueryClient();
  const answer = useMutation({
    mutationFn: (accept: boolean) => answerManageOffer(g.id, accept),
    onSuccess: (r) => { toast(r === "active" ? `You're managing for ${g.seller_first_name}.` : "Declined."); void qc.invalidateQueries({ queryKey: GRANTS_KEY }); },
    onError: (e: unknown) => toast(userFacingError(e, "We couldn't answer that. Try again.")),
  });
  const on = heldParts(g).map((p) => managerPartLabel(p, g.seller_first_name));
  return (
    <section className={card} aria-labelledby={`offer-${g.id}`} data-manager-offer={g.id}>
      <h2 id={`offer-${g.id}`} className="text-base font-semibold">{g.seller_first_name} asked you to help sell</h2>
      <NextStep className="mt-1" value={{ who: "you", text: "Accept or decline" }} />
      <p className="mt-2 text-ds-14">You get {shareWords(g)}. {g.seller_first_name} approves each listing before it posts.</p>
      <p className="mt-1 text-ds-13 text-muted-foreground">You handle: {on.join(", ")}</p>
      <div className="mt-3 flex flex-wrap justify-end gap-2">
        <Button variant="outline" className="rounded-full" disabled={answer.isPending} onClick={() => answer.mutate(false)}>Decline</Button>
        <Button className="rounded-full" disabled={answer.isPending} onClick={() => answer.mutate(true)}>Accept</Button>
      </div>
    </section>
  );
}

/** "Set up payouts to get your share", shown to an active manager until their own payout account is ready. */
function ManagerPayoutPrompt() {
  const block = usePayoutSetupBlock();
  const { payoutPrompt } = useStripeConnectStatus();
  if (payoutPrompt.kind !== "setup") return null;
  if (block === "paused") return <PayoutSetupPausedNotice />;
  // DEC-273: only once the server says money is owed to them (a share recorded; payout_setup_hire_allowed counts
  // manager shares from 20261203154639), the same rule SellerPayoutPrompt uses. Before that, setup would be refused,
  // and the needs_hire notice's "once you're hired" words are wrong for a manager, so nothing shows.
  if (block === "needs_hire") return null;
  return (
    <div className="mt-3 rounded-2xl bg-muted/50 p-3" data-manager-payout-prompt="">
      <NextStep value={{ who: "you", text: "Set up payouts to get your share" }} />
      <div className="mt-2 flex justify-end">
        <Button asChild className="rounded-full"><Link to="/profile?tab=payment">Set up payouts</Link></Button>
      </div>
    </div>
  );
}

const PAYOUT_WORDS = { pending: "on its way", succeeded: "sent", failed: "didn't go through; we'll try again", nothing_due: "nothing due after a refund" } as const;

/** The manager's payout screen: their share of each of the seller's sales. */
function MyShares({ g }: { g: ManagerGrant }) {
  const { data } = useOrderManagerShares();
  const mine = (data ?? []).filter((s) => s.manager_id === g.manager_id && s.seller_id === g.seller_id);
  return (
    <div className="mt-2" data-manager-shares="">
      <p className="text-ds-14 text-muted-foreground">Your share of {g.seller_first_name}'s sales: {shareWords(g)}.</p>
      {mine.length > 0 && (
        <ul className="mt-2 divide-y divide-border">
          {mine.map((s) => (
            <li key={s.order_id} className="py-2 text-ds-14" data-manager-share={s.order_id}>
              {s.paid_cents != null && s.payout_status
                ? `${formatPrice(s.paid_cents)} · ${PAYOUT_WORDS[s.payout_status]}`
                : "Sold · your share is paid once the sale is final"}
            </li>
          ))}
        </ul>
      )}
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
  const waitingOffers = o?.offers.filter((x) => x.awaiting === "seller").length ?? 0;
  const openQuestions = o?.questions.filter((x) => !x.answer).length ?? 0;
  return (
    <section className={card} aria-labelledby={`managing-${g.id}`} data-manager-managing={g.seller_id}>
      <h2 id={`managing-${g.id}`} className="text-base font-semibold">Managing</h2>
      <SegmentedControl className="mt-2" semantics="tab" ariaLabel="Whose Selling" value={view} onChange={setView}
        options={[{ value: "mine", label: "Mine" }, { value: "theirs", label: `${g.seller_first_name}'s` }]} />
      {view === "mine" ? (
        <MyShares g={g} />
      ) : !o ? (
        ov.isError ? (
          // A failed read is an error screen (reported, with a retry), not plain text (errorSurfacesReport, Builder 187).
          <ErrorState variant="inline" title="We couldn't load that." body={userFacingError(ov.error, "Try again in a moment.")} onRetry={() => void ov.refetch()} />
        ) : (
          <p className="mt-2 text-ds-14 text-muted-foreground">Loading…</p>
        )
      ) : (
        <div className="mt-3 space-y-2" data-managed-overview="">
          <NextStep value={waitingOffers > 0
            ? { who: "you", text: `Answer ${waitingOffers === 1 ? "1 offer" : `${waitingOffers} offers`} for ${g.seller_first_name}`,
                by: o.offers.find((x) => x.awaiting === "seller")?.respond_by
                  ? new Date(o.offers.find((x) => x.awaiting === "seller")!.respond_by).toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit" })
                  : null }
            : openQuestions > 0
              ? { who: "you", text: `Answer ${openQuestions === 1 ? "1 question" : `${openQuestions} questions`} for ${g.seller_first_name}` }
              : { who: "info", text: `Nothing waiting for ${g.seller_first_name} right now` }} />
          <ManagerActForSeller g={g} o={o} refresh={() => void ov.refetch()} />
          <ul className="divide-y divide-border">
            {o.items.map((i) => (
              <li key={i.id} className="flex items-center gap-3 py-2" data-managed-item={i.id}>
                <span className="min-w-0 flex-1 truncate text-ds-15">{i.title}</span>
                <span className="text-ds-13 text-muted-foreground">{i.price_cents === 0 ? "Free" : formatPrice(i.price_cents)}</span>
              </li>
            ))}
            {o.items.length === 0 && <li className="py-2 text-ds-14 text-muted-foreground">No listings yet.</li>}
          </ul>
        </div>
      )}
      <ManagerPayoutPrompt />
    </section>
  );
}

/**
 * Audit 11-10 F399: Selling draws the panel in two places. `only="status"` (top of the tab) is what is live: offers
 * to answer, sellers being managed, and the seller's own "Managed by". `only="setup"` (after the to-dos and lists)
 * is the "Let a friend sell for you" ask, a promo until it is used. Without `only`, both, in that order.
 */
export default function ManagerPanel({ only }: { only?: "status" | "setup" }) {
  const { data: grants } = useMyManagerGrants();
  if (!grants) return null;
  const open = grants.filter((g) => g.status === "offered" || g.status === "active");
  const mineAsSeller = open.find((g) => g.role === "seller");
  const offers = open.filter((g) => g.role === "manager" && g.status === "offered");
  const managing = open.filter((g) => g.role === "manager" && g.status === "active");
  const status = only !== "setup";
  const setup = only !== "status";
  // Nothing at all rather than an empty box (Selling's column is a flex gap, so an empty child still takes a gap).
  if (!(setup && !mineAsSeller) && !(status && (mineAsSeller || offers.length || managing.length))) return null;
  return (
    <div className="space-y-4" data-manager-panel={only ?? ""}>
      {status && offers.map((g) => <OfferCard key={g.id} g={g} />)}
      {status && managing.map((g) => <Managing key={g.id} g={g} />)}
      {status && mineAsSeller && <ManagedBy g={mineAsSeller} />}
      {setup && !mineAsSeller && <GrantSetup />}
    </div>
  );
}
