/**
 * DEC-573 (Declutter deep audit 12-03): an admin judged a reported listing blind. "View Listing" opened the member item
 * page, whose read shows others only live and reserved listings, so a paused, held, hidden or taken-down one read as
 * not found. declutter_admin_item (20261210211000) reads one listing and its photos whatever its status, admin only.
 * A listing report also keeps a copy now ("Item: / Price: / words / Photos: <paths>"); splitCopyPhotos pulls the
 * photo paths off its last line so the card draws them instead of printing storage paths.
 */
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";

export type AdminListing = {
  item_id: string;
  title: string;
  description: string;
  price_cents: number;
  status: string;
  seller_id: string;
  seller_hidden: boolean;
  is_seed: boolean;
  category: string;
  condition_stars: number;
  review_note: string | null;
  photo_paths: string[];
};

/** One listing as an admin sees it, whatever its status. Throws on a failed read (the dialog says so). */
export async function fetchAdminListing(itemId: string): Promise<AdminListing> {
  const data = unwrap(await supabase.rpc("declutter_admin_item", { p_item_id: itemId }));
  return data as unknown as AdminListing;
}

const STATUS_WORDS: Record<string, string> = {
  draft: "not listed yet",
  pending_review: "waiting for review",
  live: "up for sale",
  paused: "paused by the seller",
  reserved: "on hold for a buyer",
  sold: "sold",
  completed: "sold and handed over",
  ended: "ended",
  withdrawn: "taken down by the seller",
  rejected: "turned down in review",
  removed: "taken down by an admin",
  sold_elsewhere: "sold somewhere else",
};

/** "Admin view: this listing is paused by the seller." Members can't see it unless it's up for sale or on hold. */
export function adminListingBanner(l: Pick<AdminListing, "status" | "seller_hidden" | "is_seed">): string {
  const words = STATUS_WORDS[l.status] ?? l.status;
  const extra = [l.seller_hidden ? "hidden by the seller" : null, l.is_seed ? "a test listing" : null].filter(Boolean);
  return `Admin view: this listing is ${words}${extra.length ? `, ${extra.join(", ")}` : ""}.`;
}

/** Members can open the item page only for a listing that's up for sale or on hold and not hidden. */
export function membersCanSee(l: Pick<AdminListing, "status" | "seller_hidden">): boolean {
  return (l.status === "live" || l.status === "reserved") && !l.seller_hidden;
}

/** A listing report's kept copy, split into its words and the photo paths on its "Photos: " line. */
export function splitCopyPhotos(content: string): { text: string; photos: string[] } {
  const lines = content.split("\n");
  const last = lines[lines.length - 1] ?? "";
  if (!last.startsWith("Photos: ")) return { text: content, photos: [] };
  const photos = last.slice("Photos: ".length).split(", ").map((p) => p.trim()).filter(Boolean);
  return { text: lines.slice(0, -1).join("\n"), photos };
}
