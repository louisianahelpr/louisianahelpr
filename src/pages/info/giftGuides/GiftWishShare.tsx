import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SITE_ORIGIN } from "@/lib/publicPageMeta.mjs";
import { track } from "@/lib/analytics";
import { WISH, HINTS } from "@/content/giftWishList";
import { LISTS } from "@/content/giftListsManage";
import { newWishLink, sharedListPath, wishErrorCopy } from "@/lib/giftWishListApi";
import { canStopSharing, claimShare, stopSharing } from "@/lib/giftWishListOwnApi";
import { smsHref } from "./GiftGuideShare";
import { Hint, dismissHint } from "./GiftHint";
import { KeepItLinks } from "./KeepItLinks";
import { giftGuides as G } from "@/content/giftGuides";
import type { WishRef } from "./giftList";
import type { ShareRef } from "@/lib/giftWishListApi";

/**
 * "Share my list" (owner 2026-11-20: "send their list to someone"). The first tap saves the list (signed out: a
 * snapshot; signed in: the account's list) and gets its short link, /gift-guides/list/<code>. Then a small menu: the
 * phone's own share sheet first where there is one (Messages, Messenger, anything installed), Copy link, Text message
 * (sms:) and Messenger (phones only: fb-messenger://, the web has no Messenger share link without a Facebook app id).
 * The share sheet opens from its own tap, never after the save's wait, so iOS never refuses it for a lost user gesture
 * (UX audit M5). Signed in, "Make a new link" gives the list a new code so a link sent before stops working (security
 * review #5). The link carries only the code: never a name or an email.
 */

const isMobileUa = (ua: string) => /iPhone|iPad|iPod|Android/.test(ua);

/** Messenger's share link (the app, on a phone). */
const messengerHref = (url: string) => `fb-messenger://share/?link=${encodeURIComponent(url)}`;

/**
 * `label` / `message` / `hint` (owner 2026-11-21, "share all lists"): the same menu shares a person's list or every
 * list (My lists, the gift planner), with its own button words and message and without the wish list's hint.
 */
export function GiftWishShare<R extends WishRef | ShareRef = WishRef>({ name, refs, save, signedIn = false, label = WISH.share, message = WISH.shareMessage, hint = true, quiet = false, snapshot = false }: {
  name: string; refs: R[]; save: (name: string, refs: R[]) => Promise<string>; signedIn?: boolean; label?: string; message?: string; hint?: boolean;
  /** An outline button (a list's Share inside a panel with its own primary action). */
  quiet?: boolean;
  /** FTU-1018 / FTU-1502: the link is a frozen copy kept 90 days (My Wish List signed out): say so, with sign-up links. */
  snapshot?: boolean;
}) {
  const [state, setState] = useState<"idle" | "saving" | "menu" | "failed" | "stopped">("idle");
  const [error, setError] = useState("");
  const [url, setUrl] = useState("");
  const [copied, setCopied] = useState(false);
  const [rotated, setRotated] = useState(false);
  const [code, setCode] = useState("");
  const [canStop, setCanStop] = useState(false);
  // Holiday audit 1121 (#16): a failed share's error is about the list as it was; once the list changes it goes.
  const listKey = JSON.stringify([name, refs]);
  const [seenKey, setSeenKey] = useState(listKey);
  if (seenKey !== listKey) {
    setSeenKey(listKey);
    if (state === "failed") {
      setState("idle");
      setError("");
    }
  }
  const stop = async () => {
    try {
      if (!(await stopSharing(code))) return fail(new Error("not stopped"));
      setUrl("");
      setCanStop(false);
      setState("stopped");
      track("gift_wish_list_stop_sharing", {});
    } catch (e) {
      // Shown in plain words (fail sets the alert line); the link still works until it is stopped.
      fail(e);
    }
  };
  const ua = typeof navigator === "undefined" ? "" : navigator.userAgent;
  const native = typeof navigator !== "undefined" && typeof navigator.share === "function";

  const fail = (e: unknown) => {
    // Not silent: the visitor is told in plain words, and can try again; nothing was shared.
    setError(wishErrorCopy(e) ?? WISH.shareFailed);
    setState("failed");
  };

  const go = async () => {
    dismissHint("share");
    setCopied(false);
    setRotated(false);
    setState("saving");
    try {
      const made = await save(name, refs);
      setCode(made);
      setUrl(`${SITE_ORIGIN}${sharedListPath(made)}`);
      setState("menu");
      // Holiday audit 1121: keep a token so this browser can stop the link later (an account's own list says no).
      claimShare(made).then(
        () => setCanStop(canStopSharing(made)),
        (e: unknown) => {
          // The link works either way; only "Stop sharing" is missing for it.
          console.warn("gift wish list: claim failed", e);
        },
      );
      track("gift_wish_list_link", { items: refs.length, signed_in: signedIn });
    } catch (e) {
      // Shown to the visitor in plain words (fail sets the alert line); they can tap again.
      fail(e);
    }
  };

  const rotate = async () => {
    setCopied(false);
    try {
      const code = await newWishLink();
      if (code) {
        setUrl(`${SITE_ORIGIN}${sharedListPath(code)}`);
        setRotated(true);
        track("gift_wish_list_new_link", {});
      }
    } catch (e) {
      // Shown to the visitor in plain words (fail sets the alert line); they can tap again.
      fail(e);
    }
  };

  const copy = () => {
    track("gift_wish_list_share", { via: "copy" });
    void navigator.clipboard?.writeText(url).then(
      () => setCopied(true),
      // Clipboard refused: the link is on screen to copy by hand.
      () => setCopied(false),
    );
  };

  const sheet = () => {
    track("gift_wish_list_share", { via: "sheet" });
    navigator.share({ title: name, text: message, url }).catch((e: unknown) => {
      // Cancelled, or the sheet is not allowed here: the menu's other ways stay on screen.
      console.info("gift wish list: share sheet closed", (e as { name?: string }).name);
    });
  };

  return (
    <div className="gg-wish-share" data-gift-wish-share="">
      {hint && <Hint id="share">{HINTS.share}</Hint>}
      <Button type="button" {...(quiet ? { variant: "outline" as const, size: "sm" as const, className: "gg-wish-share-btn" } : { className: "btn-grad-primary gg-wish-share-btn" })} disabled={refs.length === 0 || state === "saving"} onClick={() => void go()} data-gift-wish-share-btn="">
        {state === "saving" ? WISH.sharing : label}
      </Button>
      {state === "failed" && <p role="alert" className="gg-price-note" data-gift-wish-share-failed="">{error}</p>}
      {state === "stopped" && <p role="status" className="gg-price-note" data-gift-wish-stopped="">{LISTS.sharingStopped}</p>}
      {state === "menu" && url && (
        <div className="gg-wish-share-menu" role="group" aria-label={WISH.shareMenuLabel} data-gift-wish-share-menu="">
          {native && (
            <Button type="button" className="btn-grad-primary gg-wish-share-btn" onClick={sheet} data-gift-wish-native="">{WISH.sendWith}</Button>
          )}
          <Input className="gg-wish-link" readOnly value={url} aria-label={WISH.copyLink} onFocus={(e) => e.currentTarget.select()} data-gift-wish-link="" />
          <span className="gg-chips">
            <Button type="button" variant="outline" size="sm" className="gg-chip" onClick={copy} data-gift-wish-copy="">{copied ? WISH.copied : WISH.copyLink}</Button>
            {/* FTU-1037 (fix queue 12-03): sms: does nothing on a Windows or Linux desktop, so phones only; Messenger
                rides the phone's own share sheet ("Send with...") and gets its own chip only where there is none. */}
            {isMobileUa(ua) && (
            <Button asChild variant="outline" size="sm" className="gg-chip">
              <a href={smsHref(url, message, ua)} onClick={() => track("gift_wish_list_share", { via: "text" })} data-gift-wish-text="">{WISH.text}</a>
            </Button>
            )}
            {isMobileUa(ua) && !native && (
              <Button asChild variant="outline" size="sm" className="gg-chip">
                <a href={messengerHref(url)} onClick={() => track("gift_wish_list_share", { via: "messenger" })} data-gift-wish-messenger="">{WISH.messenger}</a>
              </Button>
            )}
          </span>
          <p className="gg-price-note">{WISH.shareNote}</p>
          {/* FTU-1018 / FTU-1502: signed out, the link is a copy of the list as it is now, kept 90 days. Say so. */}
          {snapshot && (
            <p className="gg-price-note" data-gift-wish-snapshot-note="">
              {G.keep.shareSnapshot} <KeepItLinks back="/gift-guides/my-list" tail={G.keep.oneLink} />
            </p>
          )}
          {canStop && <Button type="button" variant="link" size="inline" className="gg-link" onClick={() => void stop()} data-gift-wish-stop="">{LISTS.stopSharing}</Button>}
          {signedIn && (
            <p className="gg-price-note" data-gift-wish-rotate-row="">
              {rotated ? <span role="status" data-gift-wish-rotated="">{WISH.newLinkDone}</span> : (
                <Button type="button" variant="link" size="inline" className="gg-link" onClick={() => void rotate()} data-gift-wish-rotate="">{WISH.newLink}</Button>
              )}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
