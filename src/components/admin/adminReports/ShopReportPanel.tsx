/**
 * A shop or shop-item report in the admin reports queue (Shops H2, 20261105182210): the copy the report kept, a link
 * to the shop, and the one action that fits. "Hide Shop" hides the whole shop (shops_admin_set_hidden; the owner
 * reads the reason) and "Take It Down" takes the item off the shop (shops_admin_take_down_item: rejected with the
 * reason, the owner told, the 30-day re-check starts). Either resolves the report.
 * Social pages (20261203192627, 12-03 L2): a reported shop's Instagram, Facebook and TikTok links show as plain text
 * (never clickable here), each with "Remove", plus "Remove all links" (shops_admin_clear_links, with a reason the
 * owner reads). Removing a link leaves the report open.
 */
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
import type { ReportedShop } from "@/lib/shops/reports";
import { shopCanComeDown } from "./reportedShops";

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
  (err as { userMessage?: string } | null)?.userMessage ?? "That didn't work. Refresh the reports list and try again.";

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
  const links = shopLinks(shop).filter((l) => !removed.has(l.kind));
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
      if (isItem) await api.takeDownShopItem(shop.reported_id, note.trim(), reportId);
      else await api.hideReportedShop(shop.shop_id, note.trim(), reportId);
      toast(isItem ? "Item taken down. Its owner was told why." : "Shop hidden. The owner was told why.");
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
      {content && <p className="whitespace-pre-wrap [overflow-wrap:anywhere]"><span className="font-semibold">Reported {isMessage ? "message" : isItem ? "item" : "shop"}: </span>{content}</p>}
      {shop && !isMessage && !shopCanComeDown(shop) && (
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
      </div>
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
          <DialogHero title={linkTarget === "all" ? "Remove all links?" : linkTarget ? "Remove this link?" : isItem ? "Take this item down?" : "Hide this shop?"} />
          <DialogDescription>
            {linkTarget
              ? `${linkTarget === "all" ? "Every link" : `The ${LINK_NAME[linkTarget]} link`} comes off "${shop?.label ?? "this shop"}" now. The owner reads your reason and can add a different one in Edit shop.`
              : isItem
              ? `"${shop?.label ?? "This item"}" comes off the shop now, and the owner's next items are checked for 30 days. Orders already placed carry on. The owner reads your reason.`
              : `"${shop?.label ?? "This shop"}" leaves Shops now: members can no longer find it or open its page. Open orders are refunded in full, and orders still waiting are cancelled with no charge. The owner reads your reason.`}
          </DialogDescription>
          <Textarea aria-label="Reason the owner reads" value={note} maxLength={500} rows={3} onChange={(e) => setNote(e.target.value)} />
          <DialogFooter>
            <DialogSecondaryAction disabled={busy}>Cancel</DialogSecondaryAction>
            <DialogDestructiveAction onClick={submit} disabled={busy || note.trim().length < 3}>
              {busy ? "Working…" : linkTarget === "all" ? "Remove all links" : linkTarget ? "Remove" : isItem ? "Take It Down" : "Hide Shop"}
            </DialogDestructiveAction>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
