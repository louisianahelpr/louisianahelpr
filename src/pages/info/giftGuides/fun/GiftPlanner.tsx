import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { RoundIconButton } from "@/components/ui/RoundIconButton";
import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { useAuthReady } from "@/hooks/useAuthReady";
import { track } from "@/lib/analytics";
import { FUN_WORDS as W, dollars, parseDollars, personMoney, planMoney, type PlanIdea, type PlanPerson } from "@/content/giftGuideFun1120";
import { successToast } from "@/lib/toast";
import { useGiftList } from "../giftList";
import { useGuideWords } from "../useGuideWords";
import { FunBody, funHeader } from "./FunPage";
import { PublicHeaderPage } from "@/components/marketing/PublicHeaderPage";
import { planActions as A, usePlan } from "./plannerStore";
import { restorePerson, useAccountSyncRetry } from "./plannerSync";
import { PriceAlertsOptIn } from "./PriceAlertsOptIn";
import { PRINTABLES, PRINTABLES_PATH, isShown } from "@/content/printables";
import { storeForLink } from "@/content/giftGuideCatalog";
import { PickThumb } from "../GiftGuideView";
import { GiftOut } from "../GiftOut";
import { GuidePicksPicker, type GuidePick } from "./GuidePicksPicker";
import { plannerPrice, privateIdeas, shareListOf } from "../saveForPeople";
import { ShareAllLists } from "../SaveForSomeone";
import { AmazonCartForList } from "../AmazonCartButton";
import { AnyStoreAdd } from "../AnyStoreAdd";
import { useOurLinkSync } from "../wishLinkSync";
import { ListLine } from "../ManageList";
import { GiftWishShare } from "../GiftWishShare";
import { KeepItLinks } from "../KeepItLinks";
import { giftGuides as G } from "@/content/giftGuides";
import { WISH } from "@/content/giftWishList";
import { LISTS } from "@/content/giftListsManage";
import { shareGiftLists } from "@/lib/giftWishListApi";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";

/**
 * /gift-guides/planner (owner 2026-11-20): the people you're shopping for (a name only), a budget each, gift ideas
 * (typed, from the wish list, or from our guides: GuidePicksPicker, owner 11-21), Bought marks, and spent vs budget per person and in total. Saved on this device, and
 * on the account when signed in (plannerStore). Private: nothing here is shared. Guard: src/test/giftGuideFun1120.test.tsx.
 * Owner 2026-11-22 ("This needs a major polish"): one calm card per person (name and budget, the total line and bar,
 * the gifts with photo, name, price and a Bought box, then the add tools), ending in one action row: Share this list
 * as the primary button with the 90-day note as small help under it, and Remove as a small quiet button that asks
 * first. "Add a person" is one compact row; the price alerts card is a title, a line, the email, one consent box and
 * the button; the saved-where line is one small line. Guard: src/test/plannerPolish1122.test.tsx.
 */
const PATH = "/gift-guides/planner" as const;
const PLANNER_SHEET = PRINTABLES.find((p) => p.id === "gift-planner-sheet");

/**
 * A person's Bought bar (holiday audit 1121 #8: the list line above it counts what was ADDED against the budget, as the
 * guides' My lists does, and this bar had its own "$40 left" counting only what was BOUGHT; the same word for two
 * numbers). The bar and its words now say Bought only; "left" and "over" are the list line's, the same on both screens.
 */
function MoneyBar({ p }: { p: PlanPerson }) {
  const m = personMoney(p);
  if (p.budget === undefined && m.spent === 0) return null;
  const pct = m.budget > 0 ? Math.min(100, Math.round((m.spent / m.budget) * 100)) : 100;
  return (
    <>
      {p.budget !== undefined && (
        <div className="gg-plan-bar" role="progressbar" aria-valuemin={0} aria-valuemax={m.budget} aria-valuenow={m.spent} aria-label={W.plannerSpentOf(dollars(m.spent), dollars(m.budget))}>
          <i className={m.over ? "over" : ""} style={{ width: `${pct}%` }} />
        </div>
      )}
      <p className="gg-plan-money m-0" data-plan-money={p.id}>
        <span>{W.plannerBoughtAmount(dollars(m.spent))}</span>
      </p>
    </>
  );
}

function Person({ p, index }: { p: PlanPerson; index: number }) {
  const [budgetText, setBudgetText] = useState(p.budget !== undefined ? String(p.budget) : "");
  const [err, setErr] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [fromGuides, setFromGuides] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const list = useGiftList();
  const share = shareListOf(p);
  const hidden = privateIdeas([p]);
  const added = new Set(p.ideas.flatMap((i) => (i.href ? [i.href] : [])));
  // Owner 11-21: a guide pick comes in with its name, the price its guide shows, its shop link and its photo.
  const addPick = (g: GuidePick) => {
    if (added.has(g.href)) return;
    const price = plannerPrice(g);
    A.addIdea(p.id, { name: g.name, href: g.href, guide: g.guide, ...(price !== undefined ? { price } : {}), ...(g.image ? { image: g.image } : {}) });
  };
  // Holiday audit 1121: removing a gift or a person says so with Undo (as My Wish List does).
  const removeIdea = (idea: PlanIdea, at: number) => {
    A.removeIdea(p.id, idea.id);
    successToast(WISH.removedGift(idea.name), { action: { label: WISH.undo, onClick: () => A.restoreIdea(p.id, idea, at) } });
  };
  const removePerson = () => {
    A.removePerson(p.id);
    successToast(WISH.removedGift(p.name), { action: { label: WISH.undo, onClick: () => restorePerson(p, index) } });
  };
  // UX audit M2: the budget saves as it is typed (when it is an amount); a typed non-amount says so at once.
  const typeBudget = (text: string) => {
    setBudgetText(text);
    if (!text.trim()) {
      setErr(null);
      return A.setBudget(p.id, undefined);
    }
    const v = parseDollars(text);
    if (v === undefined) return setErr(W.plannerBadAmount);
    setErr(null);
    A.setBudget(p.id, v);
  };
  return (
    <li className="gg-plan-person" data-plan-person={p.id}>
      <div className="gg-plan-head">
        <Input aria-label={W.plannerPersonName} value={p.name} maxLength={40} onChange={(e) => A.renamePerson(p.id, e.target.value)}
          onBlur={() => { if (!p.name.trim()) A.renamePerson(p.id, W.plannerUnnamed); }} data-plan-name={p.id} />
        {/* Holiday audit 1121 (#17): a $ inside the box, so "50" reads as $50. */}
        <span className="gg-money-box gg-plan-budget"><span className="gg-money-sign" aria-hidden="true">$</span>
          <Input aria-label={`${W.plannerBudget} (${p.name})`} placeholder={W.plannerBudget} inputMode="decimal" value={budgetText}
            onChange={(e) => typeBudget(e.target.value)} data-plan-budget={p.id} /></span>
      </div>
      {/* Owner 11-21: the list's gifts and total against the budget, as in the guides' sheet ("$36.75 left of $100"). */}
      {(p.ideas.length > 0 || p.budget !== undefined) && (
        <div className="gg-plan-sum">
          {p.ideas.length > 0 && <p className="gg-plan-money m-0" data-plan-list-line={p.id}><ListLine p={p} /></p>}
          <MoneyBar p={p} />
        </div>
      )}
      {/* FTU-1043 (fix queue 12-03): the checkbox and price box had screen-reader labels only. */}
      {p.ideas.length > 0 && <p className="gg-fun-note m-0" data-plan-bought-key={p.id}>{W.plannerBoughtKey}</p>}
      {p.ideas.length > 0 && (
        <ul className="gg-fun-list gg-plan-ideas" aria-label={`${W.plannerIdeas} (${p.name})`}>
          {p.ideas.map((i, k) => (
            <li key={i.id} className={i.bought ? "gg-plan-idea bought" : "gg-plan-idea"} data-plan-idea={i.id}>
              <label className="gg-plan-check h-11 w-11">
                <Checkbox checked={i.bought} aria-label={`${W.plannerBought}: ${i.name}`} onCheckedChange={(v) => A.setIdea(p.id, i.id, { bought: v === true })} data-plan-bought={i.id} />
              </label>
              {i.image && <PickThumb pick={{ name: i.name, href: i.href ?? "", store: storeForLink(i.href), image: i.image }} size={40} />}
              <span className="gg-plan-iname">
                <span className="gg-plan-iname-t">{i.name}</span>
                {/* Owner 11-21: an idea with a shop link says "Shop", so Bought and Shop both work from the planner. */}
                {i.href && (
                  <GiftOut href={i.href} className="gg-link gg-plan-shop">
                    <span data-plan-shop={i.id}>{W.plannerShop}</span><span aria-hidden="true">&nbsp;›</span>
                    <span className="sr-only"> {i.name}, opens in a new tab</span>
                  </GiftOut>
                )}
              </span>
              <span className="gg-money-box gg-plan-price"><span className="gg-money-sign" aria-hidden="true">$</span><Input aria-label={`${W.plannerIdeaPrice}: ${i.name}`} placeholder={W.plannerIdeaPrice} inputMode="decimal" defaultValue={i.price !== undefined ? String(i.price) : ""}
                onBlur={(e) => {
                  const t = e.target.value.trim();
                  const v = t ? parseDollars(t) : undefined;
                  if (t && v === undefined) return setErr(W.plannerBadAmount);
                  setErr(null);
                  A.setIdea(p.id, i.id, { price: v });
                }} data-plan-price={i.id} /></span>
              <RoundIconButton className="gg-fun-x" aria-label={W.plannerRemoveIdea(i.name)} onClick={() => removeIdea(i, k)} data-plan-remove-idea={i.id}>
                <span aria-hidden="true">×</span>
              </RoundIconButton>
            </li>
          ))}
        </ul>
      )}
      <div className="gg-plan-tools">
        {/* Owner 11-21 ("someone can just type in ideas ... and we find a link or closest match"): the one Gift idea box
            takes a typed idea or a pasted link from any store; a price goes on the idea's own row once it is added. */}
        <AnyStoreAdd person={p} extra={
          <Button type="button" variant="outline" size="sm" aria-haspopup="dialog" onClick={() => setFromGuides(true)} data-plan-from-guides={p.id}>{W.plannerFromGuides}</Button>
        } />
        {/* Owner 11-21 (Amazon Buy Now): every Amazon gift on this list in one add-to-cart link. */}
        <AmazonCartForList person={p} />
        {list.picks.length > 0 && (
          <Button type="button" variant="link" size="inline" className="gg-link" aria-expanded={picking} onClick={() => setPicking((v) => !v)} data-plan-from-list={p.id}>{W.plannerFromList}</Button>
        )}
        {picking && (
          <ul className="gg-fun-list">
            {list.picks.map((s) => (
              <li key={s.href}>
                <Button type="button" variant="outline" size="sm" className="h-auto whitespace-normal text-left"
                  onClick={() => { A.addIdea(p.id, { name: s.name, href: s.href, ...(s.guide ? { guide: s.guide } : {}), ...(s.id ? { item: s.id } : {}) }); setPicking(false); }}>
                  + {s.name}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <GuidePicksPicker open={fromGuides} onOpenChange={setFromGuides} personName={p.name} added={added} onPick={addPick} />
      {err && <p className="gg-fun-err" role="alert">{err}</p>}
      {/* Owner 2026-11-22: one tidy action row. Owner 11-21 ("share all lists"): this person's list as a link (names
          and gifts from our guides only), the primary button, its 90-day note as small help under it. Holiday audit
          1121: removing a person is a labelled button at the bottom (never beside the budget box), now quiet and asked
          first, with Undo after. */}
      <div className="gg-plan-acts">
        {share.items.length > 0 && (
          <div className="gg-plan-share">
            <GiftWishShare name={p.name} refs={share.items} label={WISH.shareThisList} message={WISH.shareListsMessage} hint={false} save={() => shareGiftLists([share])} />
            <p className="gg-plan-help" data-plan-share-note={p.id}>{WISH.shareListsNote}{hidden > 0 ? ` ${WISH.sharePrivate(hidden)}` : ""}</p>
          </div>
        )}
        <Button type="button" variant="ghost" size="inline" className="gg-list-delete gg-plan-remove" onClick={() => setConfirming(true)} data-plan-remove={p.id}>{W.plannerRemovePerson(p.name)}</Button>
      </div>
      <BrandConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={W.plannerRemoveTitle(p.name)}
        description={W.plannerRemoveBody(p.name, p.ideas.length)}
        primaryLabel={W.plannerRemovePerson(p.name)}
        primaryTone="sienna"
        primaryHaptic="warning"
        onPrimary={() => { setConfirming(false); removePerson(); }}
        secondaryLabel={W.plannerRemoveKeep}
      />
    </li>
  );
}

export default function GiftPlanner() {
  useGuideWords(); // PUB-15: see SwipeGifts
  const plan = usePlan();
  const { user, isReady } = useAuthReady();
  const { state: sync, retry } = useAccountSyncRetry(user?.id ?? null, isReady);
  // Owner 11-21: gifts from any store switch to our link once we made it (never before the account's plan is merged).
  // Audit 1121 High: nothing on the page can be changed before the account's plan is merged in (an early add used to
  // replace the account's plan).
  const ready = isReady && (!user || sync !== "device");
  useOurLinkSync(plan, ready);
  const [name, setName] = useState("");
  // V-526 (fix queue 1203 Q3-11): a budget can go in with the name (optional; the person's card keeps its own box).
  const [newBudget, setNewBudget] = useState("");
  const [addErr, setAddErr] = useState<string | null>(null);
  const total = planMoney(plan);
  // FTU-1020 (Q4-50 review): Left / Over adds up only the people with a budget (each one's card line), so a person with
  // no budget and $80 of ideas never turns Mom's "$50 left" into "$30 Over". Planned still counts everyone.
  const planLeft = Math.round(plan.people.reduce((t, p) => (p.budget === undefined ? t : t + p.budget - personMoney(p).planned), 0) * 100) / 100;
  const add = (e: FormEvent) => {
    e.preventDefault();
    // Holiday audit 1121 (#11): an empty name, or the 50-person limit, says why (it did nothing and said nothing).
    if (!name.trim()) return setAddErr(LISTS.nameFirst);
    const budget = newBudget.trim() ? parseDollars(newBudget) : undefined;
    if (newBudget.trim() && budget === undefined) return setAddErr(W.plannerBadAmount);
    const id = A.addPerson(name.trim());
    if (!id) return setAddErr(LISTS.peopleFull);
    if (budget !== undefined) A.setBudget(id, budget);
    track("gift_planner_person_added", { people: plan.people.length + 1 });
    setName("");
    setNewBudget("");
    setAddErr(null);
  };
  return (
    <PublicHeaderPage {...funHeader(W.plannerTitle)}>
      <FunBody title={W.plannerTitle} path={PATH}>
      <p className="gg-fun-lead">{W.plannerLead}</p>
      {plan.people.length > 0 && (
        <div className="gg-fun-card" aria-labelledby="plan-totals" data-plan-totals="">
          <p id="plan-totals" className="gg-finder-q m-0 mb-2">{W.plannerTotals}</p>
          {/* FTU-1020 (Q4-50): the cards' rule (budget minus every idea added), so Totals never says $100 left beside a
              person $20 over; Budget and Left hide with no budget at all, and Bought is its own line under them. */}
          <div className="gg-plan-totals">
            {total.budget > 0 && <div><b data-plan-total-budget="">{dollars(total.budget)}</b><span>{W.plannerTotalBudget}</span></div>}
            <div><b data-plan-total-planned="">{dollars(total.planned)}</b><span>{W.plannerTotalPlanned}</span></div>
            {total.budget > 0 && (planLeft < 0 ? (
              <div><b data-plan-total-left="" className="text-[#b26862]">{dollars(-planLeft)}</b><span>{W.plannerTotalOver}</span></div>
            ) : (
              <div><b data-plan-total-left="">{dollars(planLeft)}</b><span>{W.plannerTotalLeft}</span></div>
            ))}
          </div>
          {/* FTU-1020 (Q4-50 review): Planned counts everyone, Left only the budgeted people, so say so when both kinds are here. */}
          {total.budget > 0 && plan.people.some((p) => p.budget === undefined) && <p className="gg-fun-note text-center m-0 mt-1" data-plan-total-left-note="">{W.plannerTotalLeftNote}</p>}
          <p className="gg-fun-note text-center" data-plan-total-bought="">{W.plannerTotalBoughtLine(dollars(total.spent), total.bought, total.ideas)}</p>
        </div>
      )}
      {!ready && <p className="gg-fun-note" role="status" data-plan-loading="">{W.plannerLoading}</p>}
      {ready && plan.people.length === 0 && <p className="gg-fun-note" data-plan-empty="">{W.plannerEmpty}</p>}
      {/* V-526: before the first person, the three steps and a greyed example of a filled-in person. */}
      {ready && plan.people.length === 0 && (
        <>
          <ol className="gg-plan-steps" data-plan-steps="">{G.plannerSteps.map((step) => <li key={step}>{step}</li>)}</ol>
          <p className="gg-plan-example" aria-hidden="true" data-plan-example=""><span>{G.plannerExampleTag}</span> {G.plannerExample}</p>
        </>
      )}
      <fieldset className="m-0 min-w-0 border-0 p-0" disabled={!ready} data-plan-editable={ready ? "" : undefined}>
      <ul className="gg-fun-list gg-plan-people">{plan.people.map((p, k) => <Person key={p.id} p={p} index={k} />)}</ul>
      {/* Owner 2026-11-22: "Add a person" is one compact row (the box and the button the same 44px height). Each asks
          for 44px by class (the box h-11, the button size="sm"), the height the CSS draws (sweep geometry, 1122). */}
      <form className="gg-fun-row gg-plan-add" onSubmit={add}>
        <Input className="h-11" aria-label={W.plannerPersonName} placeholder={W.plannerPersonName} value={name} maxLength={40} aria-invalid={addErr === LISTS.nameFirst || undefined}
          aria-describedby={addErr ? "gg-plan-add-err" : undefined} onChange={(e) => { setName(e.target.value); if (addErr === LISTS.nameFirst) setAddErr(null); }} data-plan-new-name="" />
        <span className="gg-money-box gg-plan-budget" data-plan-new-budget-box=""><span className="gg-money-sign" aria-hidden="true">$</span>
          <Input className="h-11" aria-label={W.plannerBudget} placeholder={W.plannerBudget} inputMode="decimal" value={newBudget}
            onChange={(e) => { setNewBudget(e.target.value); if (addErr === W.plannerBadAmount) setAddErr(null); }} data-plan-new-budget="" /></span>
        <Button type="submit" size="sm" className="btn-grad-primary gg-plan-add-btn" data-plan-add-person="">{W.plannerAddPerson}</Button>
      </form>
      {addErr && <p id="gg-plan-add-err" className="gg-fun-err" role="alert" data-plan-add-err="">{addErr}</p>}
      {/* Two lists or more: one link for all of them (one list shares from its own card). */}
      <ShareAllLists plan={plan} soloNote={false} />
      </fieldset>
      {/* Saved-gift price alerts (owner 2026-11-21): the opt-in under the lists, once there is someone on them. */}
      {plan.people.length > 0 && <PriceAlertsOptIn />}
      {/* Owner 2026-11-22: where it is saved, one small line (the log-in link inline). */}
      <p className="gg-fun-note gg-plan-sync" data-plan-sync={sync}>
        {sync === "error" && user ? (
          <span role="alert" data-plan-sync-failed="">{W.plannerSyncFailed}{" "}
            <Button type="button" variant="link" size="inline" className="gg-link" onClick={retry} data-plan-sync-retry="">{W.plannerSyncRetry}</Button>
          </span>
        ) : sync === "account" ? W.plannerSavedAccount : W.plannerSaved}{" "}
        {/* FTU-1019: the same words as My Wish List, and both links come back here. */}
        {!user && <KeepItLinks back="/gift-guides/planner" tail={G.keep.allDevices} />}
      </p>
      <p className="gg-plan-more">
        <Link to="/gift-guides/swipe" className="gg-link" data-plan-find-gifts="">{W.plannerFindGifts} ›</Link>
        {/* Owner 2026-11-20: the printable gift list and budget sheet, once the owner's file is in (src/content/printables.ts). */}
        {PLANNER_SHEET && isShown(PLANNER_SHEET) && (
          <Link to={`${PRINTABLES_PATH}#${PLANNER_SHEET.id}`} className="gg-link" data-plan-printable="">{PLANNER_SHEET.title} ›</Link>
        )}
      </p>
      </FunBody>
    </PublicHeaderPage>
  );
}
