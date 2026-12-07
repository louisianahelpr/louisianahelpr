import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { giftGuides as G } from "@/content/giftGuides";
import { guideBySlug } from "@/content/giftGuideCatalog";
import { WISH } from "@/content/giftWishList";
import { LISTS } from "@/content/giftListsManage";
import { saveWishList } from "@/lib/giftWishListApi";
import { useAuthReady } from "@/hooks/useAuthReady";
import { GiftGuideTile } from "./GiftGuideTile";
import { PickThumb } from "./GiftGuideView";
import { GiftOut } from "./GiftOut";
import { GiftWishShare } from "./GiftWishShare";
import { useGiftToastLift } from "./giftToastLift";
import { KeepItLinks } from "./KeepItLinks";
import { usePlan } from "./fun/plannerStore";
import { useAccountSync } from "./fun/plannerSync";
import { DeleteMyList } from "./DeleteMyList";
import { DEFAULT_LIST_NAME, Heart, listName, listRefs, pickId, putBackInWishList, removeFromWishList, setListName, useGiftList, type SavedPick } from "./giftList";
import { useWishItems, type WishItem } from "./wishListItems";
import { retryWishListSync, useSyncProblem } from "./wishListSync";
import { giftNameProblem } from "@/lib/giftNameClean";
import { PickPrice, showsPrice } from "@/components/giftGuides/PickPrice";
import { isOur25DaysPage } from "@/lib/our25DaysPage.mjs";

/**
 * /gift-guides/my-list (owner 2026-11-18 "My list"; 2026-11-20 "My Wish List": "add something that they can add to
 * their list and send their list to someone"): the list's name (editable, never required), the saved guides as tiles,
 * then every saved gift as a row (photo and name as one link to the store with our link, where it is sold) and "Share my list". Each saved gift
 * wears a filled heart in its top-right corner (owner 11-20, replacing the Remove buttons): a tap takes it off the list,
 * the heart goes to an outline and the row stays for this visit (a second tap saves it again), with "Removed · Undo".
 * Empty: one line saying how to fill it. A saved gift the guides no longer carry is left out (never a dead row).
 */

function WishThumb({ item }: { item: WishItem }) {
  const [failed, setFailed] = useState(false);
  if (item.pick) return <PickThumb pick={item.pick} />;
  if (item.image && !failed) {
    return (
      <span className="gg-photo">
        <img className="gg-thumb" loading="lazy" decoding="async" src={item.image} alt="" width={52} height={52} referrerPolicy="no-referrer-when-downgrade" onError={() => setFailed(true)} />
      </span>
    );
  }
  return <span className="gg-thumb gg-letter" aria-hidden="true">{item.store}</span>;
}

/** A small business's own page (not an affiliate link), in a new tab. */
function PlainOut({ href, className, children }: { href: string; className?: string; children: React.ReactNode }) {
  if (!/^https:\/\//.test(href)) return <span className={className}>{children}</span>;
  return <a href={href} target="_blank" rel="noopener noreferrer" className={className} data-gift-sb-out="">{children}</a>;
}

/** A gift with no link to open (a 25 Days sponsor with no page of its own): the same block, not a link. */
function NoLink({ className, children }: { href: string; className?: string; children: React.ReactNode }) {
  return <span className={`${className ?? ""} gg-item-plain`} data-gift-no-link="">{children}</span>;
}

/**
 * One gift on a wish list: photo and name as ONE link (owner 11-21: "remove the shop at button, when they click the
 * title of the image it will go there to the link"), where, and, on the owner's own list, the heart (outside the link).
 */
export function WishRow({ item, heart }: { item: WishItem; heart?: { saved: boolean; onToggle: () => void } }) {
  // Walk 12-1 #170 (owner 11-24: the website does not link to /25days, Facebook only): a hearted 25 Days sponsor with
  // no page of its own carries our /25days page as its href; on My Wish List and a shared list it is a row, not a link.
  const noLink = isOur25DaysPage(item.href);
  const Out = noLink ? NoLink : item.out === "plain" ? PlainOut : GiftOut;
  return (
    <li className={heart ? "gg-wish-row gg-wish-mine" : "gg-wish-row"} data-gift-wish-item={item.id} {...(heart && !heart.saved ? { "data-gift-wish-removed": "" } : {})}>
      <Out href={item.href} className="gg-item">
        <WishThumb item={item} />
        <span className="gg-nm">
          <span className="gg-nm-name">{item.name}</span>
          {/* UX audit M6: a business shows its town ("Baton Rouge area"), never "On Baton Rouge area". */}
          {item.store && <small className="gg-nm-meta"><span>{item.out === "plain" ? item.store : G.onStore(item.store)}</span>{item.pick && showsPrice(item.pick) ? <> · <PickPrice pick={item.pick} /></>
            : item.out === "affiliate" && <> · <span data-gift-wish-no-price="">{LISTS.priceAtStore}</span></>}</small>}
        </span>
        {!noLink && <span className="sr-only"> ({G.newTab})</span>}
      </Out>
      {heart && (
        <Heart saved={heart.saved} label={heart.saved ? WISH.removeLabel(item.name) : WISH.saveLabel(item.name)} onToggle={heart.onToggle} className="gg-heart-pick gg-heart-wish"
          data={{ "data-gift-wish-remove": item.id }} />
      )}
    </li>
  );
}

export function GiftGuideMyList() {
  const list = useGiftList();
  const { user, isReady } = useAuthReady();
  // FTU-1500: the planner store shows nothing until it knows who is looking, and a signed-in person's lists live on
  // the account. Opened straight (a link, a reload, the landing page), no guide page has done this yet.
  useAccountSync(user?.id ?? null, isReady);
  // Every saved gift, an old save (no guide) included: it is looked up in the loaded guides.
  const refs = list.picks.map((p) => ({ g: p.guide ?? "", i: pickId(p) }));
  const { items, loading, missing, missingIds } = useWishItems(refs);
  const guides = list.guides.map((s) => guideBySlug(s)).filter((g) => g !== undefined);
  // Gifts taken off this visit: still shown where they were, outlined, until a tap (or Undo) saves them again.
  const [gone, setGone] = useState<{ item: WishItem; pick: SavedPick; index: number }[]>([]);
  // Empty only once nothing is drawn: the just-unhearted rows (and their Undo) still show (#109).
  const empty = guides.length === 0 && list.picks.length === 0 && gone.length === 0;
  // A removal is read out (UX audit M3); the row stays (its heart now an outline), so focus stays on the heart.
  const [announce, setAnnounce] = useState("");
  const [toast, setToast] = useState<{ item: WishItem; pick: SavedPick; index: number } | null>(null);
  useGiftToastLift(!!toast);
  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 6000);
    return () => window.clearTimeout(t);
  }, [toast]);
  // The name as typed: kept on the list only while it has no link or phone number (verify audit L), so the list, the
  // account's copy and any share always hold the last good name.
  const [typed, setTyped] = useState<string | null>(null);
  // FTU-1036: the delete empties the list, so its "deleted" line lives here, where it outlasts the emptied block.
  const [deletedNote, setDeletedNote] = useState<string | null>(null);
  const nameBad = typed !== null && giftNameProblem(typed) !== null;
  const syncProblem = useSyncProblem();
  const onName = (v: string) => {
    setTyped(v);
    if (!giftNameProblem(v)) setListName(v);
  };
  const listRef = useRef<HTMLOListElement>(null);
  // FTU-1500: gifts saved for someone else live on that person's list (the planner), never here; say where they are.
  const otherPeople = usePlan().people.filter((p) => p.ideas.length > 0 && p.name.trim());
  const others = otherPeople.map((p) => p.name.trim());
  const remove = (it: WishItem) => {
    const index = list.picks.findIndex((p) => pickId(p) === it.id);
    const pick = list.picks[index];
    if (!pick) return;
    const g = { item: it, pick, index };
    setGone((xs) => [...xs.filter((x) => x.item.id !== it.id), g]);
    setToast(g);
    setAnnounce(WISH.removed(it.name));
    removeFromWishList(it.id);
  };
  const saveAgain = (g: { item: WishItem; pick: SavedPick; index: number }) => {
    if (!putBackInWishList(g.pick, g.index)) return;
    setGone((xs) => xs.filter((x) => x.item.id !== g.item.id));
    setToast((t) => (t?.item.id === g.item.id ? null : t));
    setAnnounce("");
  };
  // The saved gifts, with this visit's removed ones back in their places (outlined).
  const shown: { item: WishItem; saved: boolean }[] = items.filter((it) => !gone.some((g) => g.item.id === it.id)).map((item) => ({ item, saved: true }));
  for (const g of [...gone].sort((a, b) => a.index - b.index)) shown.splice(Math.min(g.index, shown.length), 0, { item: g.item, saved: false });
  return (
    <section aria-labelledby="gift-my-list" data-gift-my-list="">
      {/* Polish audit 1122 #9: no "← All guides" link here; the head row's back arrow already goes to /gift-guides. */}
      {/* UX audit M4: the list's own name is its big title. Owner 11-22 #13: the page's banner already says "My Wish List",
          so the default name is for screen readers only; a name she typed shows. */}
      <h2 id="gift-my-list" className={list.name.trim() && list.name.trim() !== DEFAULT_LIST_NAME ? "gg-wish-title" : "gg-wish-title sr-only"} tabIndex={-1}>{listName(list)}</h2>
      <p className="sr-only" role="status" aria-live="polite" data-gift-wish-announce="">{announce}</p>
      {/* UX audit L5: no name field on an empty list. */}
      {!empty && (
        <label className="gg-wish-name" data-gift-wish-name="">
          <span className="gg-finder-q">{WISH.nameLabel}</span>
          <Input value={typed ?? list.name} onChange={(e) => onName(e.target.value)} placeholder={WISH.namePlaceholder} aria-describedby="gift-wish-name-help" aria-invalid={nameBad || undefined} data-gift-wish-name-input="" />
          {/* One help line (one id): the hint, or why the name is not kept. */}
          <small id="gift-wish-name-help" className="gg-price-note" role={nameBad ? "alert" : undefined} {...(nameBad ? { "data-gift-wish-name-problem": "" } : {})}>
            {nameBad ? WISH.nameProblem : WISH.nameHelp}
          </small>
        </label>
      )}
      {others.length > 0 && (
        <p className="gg-price-note" data-gift-wish-others="">
          {G.alsoSaved(others.join(", "))} <Link to="/gift-guides/planner" className="gg-link" data-gift-wish-others-link="">{G.alsoSavedLink} ›</Link>
        </p>
      )}
      {empty && (
        <div className="gg-soon" data-gift-my-list-empty="">
          {/* FTU-1012 (fix queue 1203 Q3-11): gifts saved for someone else are not lost; they are listed below. */}
          <p data-gift-my-list-empty-line="">{others.length > 0 ? G.emptyMineOthers : WISH.empty}</p>
          <Link to="/gift-guides" className="gg-link">{WISH.emptyCta} ›</Link>
        </div>
      )}
      {(list.picks.length > 0 || gone.length > 0) && (
        <>
          <GiftWishShare name={listName(list)} refs={listRefs(list)} save={saveWishList} signedIn={!!user} snapshot={!user} />
          {user && syncProblem
            ? <p className="gg-price-note" role="alert"><span data-gift-wish-sync-problem="">{syncProblem}</span> <Button type="button" variant="link" size="inline" className="gg-link" onClick={retryWishListSync} data-gift-wish-sync-retry="">{WISH.syncRetry}</Button></p>
            : <p className="gg-price-note" data-gift-wish-where="">{user ? WISH.syncedNote : <>{G.keep.deviceSaved} <KeepItLinks back="/gift-guides/my-list" tail={G.keep.allDevices} /></>}</p>}
          <div className="gg-rowhead"><h3>{WISH.giftsTitle(items.length)}</h3></div>
          {loading && items.length === 0 ? (
            <p className="gg-soon" role="status">{WISH.loading}</p>
          ) : (
            <ol ref={listRef} className="gg-list gg-wish-list" data-gift-list="">
              {shown.map(({ item: it, saved }) => {
                const g = gone.find((x) => x.item.id === it.id);
                return <WishRow key={it.id} item={it} heart={{ saved, onToggle: () => (saved ? remove(it) : g && saveAgain(g)) }} />;
              })}
            </ol>
          )}
          {missing > 0 && (
            <p className="gg-wish-missing" data-gift-wish-missing="">
              {WISH.missing(missing)}{" "}
              <Button type="button" variant="link" size="inline" className="gg-link" onClick={() => missingIds.forEach(removeFromWishList)} data-gift-wish-clear-missing="">{WISH.clearMissing(missing)}</Button>
            </p>
          )}
        </>
      )}
      {toast && createPortal(
        <div className="gg-toast" role="status" data-gift-wish-toast="">
          <span className="gg-toast-text">{WISH.removedToast}</span>
          <Button type="button" variant="link" size="inline" className="gg-toast-link gg-toast-undo" onClick={() => saveAgain(toast)} aria-label={WISH.undoLabel(toast.item.name)} data-gift-wish-undo="">{WISH.undo}</Button>
        </div>,
        document.body,
      )}
      {/* FTU-1012: the people's lists (the gift planner) show here too, one row each, so a save for Mom never vanishes. */}
      {otherPeople.length > 0 && (
        <section aria-labelledby="gift-my-list-others" data-gift-wish-others-section="">
          <div className="gg-rowhead"><h3 id="gift-my-list-others">{G.othersTitle}</h3></div>
          <ul className="gg-list gg-wish-list">
            {otherPeople.map((p) => (
              <li key={p.id} className="gg-wish-row" data-gift-wish-other={p.name.trim()}>
                <Link to="/gift-guides/planner" className="gg-item">{G.otherRow(p.name.trim(), p.ideas.length)} <span aria-hidden="true">›</span></Link>
              </li>
            ))}
          </ul>
          <Link to="/gift-guides/planner" className="gg-link" data-gift-wish-open-planner="">{G.openPlanner} ›</Link>
        </section>
      )}
      {guides.length > 0 && (
        <>
          <div className="gg-rowhead"><h3>{WISH.guidesTitle}</h3></div>
          <ul className="gg-wrap">{guides.map((g) => <GiftGuideTile key={g.slug} g={g} />)}</ul>
        </>
      )}
      {/* FTU-1036: the delete sits at the very end, away from "Share my list", below the gifts and the saved guides. */}
      {user && (list.picks.length > 0 || gone.length > 0) && <DeleteMyList onDone={setDeletedNote} />}
      {deletedNote && <p className="gg-price-note" role="status" data-gift-wish-deleted="">{deletedNote}</p>}
    </section>
  );
}
