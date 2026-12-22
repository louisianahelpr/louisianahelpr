/**
 * A shop or shop-item report in the admin reports queue (Shops H2, 20261105182210): the copy the report kept, a link
 * to the shop, and the one action that fits. "Hide Shop" hides the whole shop (shops_admin_set_hidden; the owner
 * reads the reason) and "Take It Down" takes the item off the shop (shops_admin_take_down_item: rejected with the
 * reason, the owner told, the 30-day re-check starts). Either resolves the report.
 * Social pages (20261203192627, 12-03 L2): a reported shop's Instagram, Facebook and TikTok links show as plain text
 * (never clickable here), each with "Remove", plus "Remove all links" (shops_admin_clear_links, with a reason the
 * owner reads). Removing a link leaves the report open.
 * SHO-391: a chat message can be read with the lines around it and removed for both sides, which resolves the report.
 */
import { loadModule } from "@/lib/loadModule";
import { useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogDestructiveAction,
  DialogFooter,
  DialogHero,
  DialogSecondaryAction,
} from "@/components/ui/dialog";
import type { ReportedShop, ReportedTalkLine } from "@/lib/shops/reports";
import { shopCanComeDown } from "./reportedShops";
import { hideShopSentence, shopHiddenToast } from "@/lib/shops/hideShopWords";

type LinkKind = "instagram" | "facebook" | "tiktok";
const LINK_NAME: Record<LinkKind, string> = { instagram: "Instagram", facebook: "Facebook", tiktok: "TikTok" };
/** The reported shop's links that are set, in the shop page's order. */
function shopLinks(shop: ReportedShop | undefined): { kind: LinkKind; url: string }[] {
  if (!shop || shop.kind !== "shop") return [];
  const all: { kind: LinkKind; url: string | null | undefined }[] = [
    { kind: "instagram", url: shop.instagram_url },
    { kind: "facebook", url: shop.facebook_url },
    { kind: "tiktok", url: shop.tiktok_url },
  ];
  return all.flatMap((l) => (l.url ? [{ kind: l.kind, url: l.url }] : []));
}

const errorWords = (err: unknown) =>
  (err as { userMessage?: string } | null)?.userMessage ?? "That didn’t work. Refresh the reports list and try again.";

export function ShopReportPanel({ shop, reportId, content, open: reportOpen, onDone }: {
  shop: ReportedShop | undefined;
  reportId: string;
  content: string | null | undefined;
  /** The report is still pending or being looked at. */
  open: boolean;
  onDone: () => void;
}) {
  const [dialog, setDialog] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  // Social pages: which link the open confirm removes ("all" for every link); null while it is the hide/take-down confirm.
  const [linkTarget, setLinkTarget] = useState<LinkKind | "all" | null>(null);
  const [removed, setRemoved] = useState<Set<LinkKind>>(new Set());
  const isItem = shop?.kind === "shop_item";
  const isMessage = shop?.kind === "shop_talk_message";
  // SHO-336: a custom request or its price note. Nothing to take down here: the admin acts on its writer.
  const isRequest = shop?.kind === "shop_custom_request";
  const links = shopLinks(shop).filter((l) => !removed.has(l.kind));
  // SHO-391: the lines around a reported chat message; null until the admin asks for them.
  const [chat, setChat] = useState<ReportedTalkLine[] | null>(null);
  const [chatBusy, setChatBusy] = useState(false);
  const showChat = async () => {
    if (!shop) return;
    setChatBusy(true);
    try {
      const api = await loadModule(() => import("@/lib/shops/reports"));
      if (!api) return;
      setChat(await api.fetchReportedTalk(shop.reported_id));
    } catch (err) {
      toast.error(errorWords(err));
    } finally {
      setChatBusy(false);
    }
  };
  const askLink = (target: LinkKind | "all") => { setNote(""); setLinkTarget(target); setDialog(true); };
  const submit = async () => {
    if (!shop) return;
    setBusy(true);
    try {
      const api = await import("@/lib/shops/reports");
      if (linkTarget) {
        await api.clearShopLinks(shop.shop_id, linkTarget, note.trim());
        setRemoved((r) => new Set([...r, ...(linkTarget === "all" ? links.map((l) => l.kind) : [linkTarget])]));
        toast(linkTarget === "all" ? "Links removed. The owner was told why." : "Link removed. The owner was told why.");
        setDialog(false);
        return;
      }
      if (isMessage) {
        await api.removeReportedTalkMessage(shop.reported_id, reportId);
        toast("Message removed from the chat.");
        setDialog(false);
        onDone();
        return;
      }
      if (isItem) {
        await api.takeDownShopItem(shop.reported_id, note.trim(), reportId);
        toast("Item taken down. Its owner was told why.");
      } else {
        toast(shopHiddenToast(await api.hideReportedShop(shop.shop_id, note.trim(), reportId)));
      }
      setDialog(false);
      onDone();
    } catch (err) {
      toast.error(errorWords(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-2 rounded-ds-sm bg-muted/50 p-3 text-ds-11" data-shop-report={shop?.kind ?? "gone"}>
      {content && <p className="whitespace-pre-wrap [overflow-wrap:anywhere]"><span className="font-semibold">Reported {isMessage ? "message" : isRequest ? "request" : isItem ? "item" : "shop"}: </span>{content}</p>}
      {shop && !isMessage && !isRequest && !shopCanComeDown(shop) && (
        <p className="font-semibold">{isItem ? "This item is already off the shop." : "This shop is already hidden."}</p>
      )}
      <div className="flex flex-wrap gap-2">
        {/* SHO-444: a hidden shop's page is not found for an admin too (shop_visible_to has no admin branch). */}
        {shop && !shop.shop_hidden && (
          <Button size="sm" variant="outline" asChild>
            <Link to={`/shops/${shop.shop_id}`}>View Shop</Link>
          </Button>
        )}
        {shop && reportOpen && shopCanComeDown(shop) && (
          <Button size="sm" variant="outline" className="text-destructive-ink hover:text-destructive-ink" onClick={() => { setNote(""); setLinkTarget(null); setDialog(true); }}>
            {isItem ? "Take It Down" : "Hide Shop"}
          </Button>
        )}
        {isMessage && !chat && (
          <Button size="sm" variant="outline" disabled={chatBusy} onClick={showChat}>{chatBusy ? "Loading…" : "Show the chat"}</Button>
        )}
        {isMessage && reportOpen && (
          <Button size="sm" variant="outline" className="text-destructive-ink hover:text-destructive-ink" onClick={() => { setNote(""); setLinkTarget(null); setDialog(true); }}>
            Remove message
          </Button>
        )}
      </div>
      {chat && (
        <ol className="space-y-1" aria-label="The chat around this message" data-testid="shop-report-chat">
          {chat.map((l) => (
            <li key={l.id} className={`whitespace-pre-wrap [overflow-wrap:anywhere] ${l.reported ? "font-semibold" : ""} ${l.removed ? "italic" : ""}`}>
              {l.side === "shop" ? "Shop" : "Shopper"}{l.reported ? " (reported)" : ""}: {l.body}
            </li>
          ))}
        </ol>
      )}
      {links.length > 0 && (
        <div className="space-y-1" data-testid="shop-report-links">
          <p className="font-semibold">Shop links</p>
          <ul className="space-y-1">
            {links.map((l) => (
              <li key={l.kind} className="flex flex-wrap items-center gap-2">
                {/* Plain text on purpose: an admin reads a reported link, never opens it from here. */}
                <span className="min-w-0 [overflow-wrap:anywhere]"><span className="font-semibold">{LINK_NAME[l.kind]}: </span>{l.url}</span>
                {reportOpen && (
                  <Button size="sm" variant="outline" className="text-destructive-ink hover:text-destructive-ink" onClick={() => askLink(l.kind)}>
                    Remove
                  </Button>
                )}
              </li>
            ))}
          </ul>
          {reportOpen && links.length > 1 && (
            <Button size="sm" variant="outline" className="text-destructive-ink hover:text-destructive-ink" onClick={() => askLink("all")}>
              Remove all links
            </Button>
          )}
        </div>
      )}
      <Dialog open={dialog} onOpenChange={(o) => { if (!busy) setDialog(o); }}>
        <DialogContent role="alertdialog">
          <DialogHero title={linkTarget === "all" ? "Remove all links?" : linkTarget ? "Remove this link?" : isMessage ? "Remove this message?" : isItem ? "Take this item down?" : "Hide this shop?"} />
          <DialogDescription>
            {linkTarget
              ? `${linkTarget === "all" ? "Every link" : `The ${LINK_NAME[linkTarget]} link`} comes off "${shop?.label ?? "this shop"}" now. The owner reads your reason and can add a different one in Edit shop.`
              : isMessage
              ? "Both sides will see \"Removed by Louisiana Helpr\" in its place. The report keeps the words and closes."
              : isItem
              ? `"${shop?.label ?? "This item"}" comes off the shop now, and the owner's next items are checked for 30 days. Orders already placed carry on. The owner reads your reason.`
              : hideShopSentence(shop?.label ? `"${shop.label}"` : "This shop", shop)}
          </DialogDescription>
          {!isMessage && <Textarea aria-label="Reason the owner reads" value={note} maxLength={500} rows={3} onChange={(e) => setNote(e.target.value)} />}
          <DialogFooter>
            <DialogSecondaryAction disabled={busy}>Cancel</DialogSecondaryAction>
            <DialogDestructiveAction onClick={submit} disabled={busy || (!isMessage && note.trim().length < 3)}>
              {busy ? "Working…" : linkTarget === "all" ? "Remove all links" : linkTarget ? "Remove" : isMessage ? "Remove message" : isItem ? "Take It Down" : "Hide Shop"}
            </DialogDestructiveAction>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
