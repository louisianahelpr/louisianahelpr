import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { useFeature } from "@/hooks/useFeature";
import { useAuthReady } from "@/hooks/useAuthReady";
import { fetchPendingForAdmin, photoPublicUrl, reviewListing } from "@/lib/declutter/api";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { formatPrice } from "@/lib/declutter/distance";
import { AdminCard } from "../AdminViewShell";
import { Input } from "@/components/ui/input";
import { formatDistanceToNow } from "date-fns";
import { FallbackImg } from "@/components/declutter/FallbackImg";
import { PhotoOpenButton } from "@/components/ui/PhotoOpenButton";
import { useInAppPhotoViewer } from "@/components/useInAppPhotoViewer";
import { CATEGORY_LABEL } from "@/lib/declutter/categoryIcons";
import { CONDITION_LABEL } from "@/lib/declutter/conditionLabels";
import { DECLUTTER_NOT_ALLOWED, NOT_ALLOWED_HELP_PATH } from "@/lib/declutter/notAllowed";

/**
 * Declutter listings waiting for an admin (spec row 33, build decision B8):
 * since item B (owner 2026-10-29) only a listing the photo check flagged
 * or could not check (row 34, B19). Approve puts it up for sale; reject
 * needs a reason, which the seller reads. The server refuses a non-admin,
 * an admin's own listing, and approving a seller who cannot sell right now
 * (declutter_admin_review_item). Shown only while the 'declutter' switch is
 * on for this admin; it lives beside that switch (B23).
 *
 * Test accounts' listings are hidden (owner: "i should never see test stuff in
 * my admin panel", 20261028022715). "Show test listings" (off by default, not
 * remembered) brings them back for one look, so a test listing can be approved
 * in the UI instead of by SQL.
 */
interface PendingRow {
  item_id: string;
  seller_id: string;
  title: string;
  description: string;
  price_cents: number;
  area_label: string;
  ai_checked_at: string | null;
  ai_flag_reason: string | null;
  approved_listings: number;
  photo_paths: string[];
  /** DEC-578: the RPC returned these all along; the card showed none of them. */
  category?: string | null;
  condition_stars?: number | null;
  submitted_at?: string | null;
  /** DEC-578 (20261209205500): who the seller is, and whether the listing was live before (an edit was flagged). */
  seller_name?: string | null;
  was_live?: boolean | null;
}

function whyWaiting(row: Pick<PendingRow, "ai_checked_at" | "ai_flag_reason">): string {
  if (row.ai_flag_reason) return `Photo check flagged it: ${row.ai_flag_reason}`;
  if (!row.ai_checked_at) return "The photo check did not run";
  return "Waiting for a review";
}

function PendingItem({ row }: { row: PendingRow }) {
  const qc = useQueryClient();
  // DEC-599: the server refuses an admin's own listing (own_listing), so the card says so instead of offering buttons.
  const { user } = useAuthReady();
  const mine = !!user?.id && user.id === row.seller_id;
  const [note, setNote] = useState("");
  // DEC-578: a flag is usually about what is in the photo, so each one opens full size.
  const { open: openPhoto, viewer } = useInAppPhotoViewer(row.photo_paths.map((p) => photoPublicUrl(p)), row.photo_paths.map((_, i) => `Listing photo ${i + 1}`));
  const facts = [
    row.category ? CATEGORY_LABEL[row.category] ?? row.category : null,
    row.condition_stars ? CONDITION_LABEL[row.condition_stars] ?? null : null,
    row.submitted_at ? `Sent ${formatDistanceToNow(new Date(row.submitted_at), { addSuffix: true })}` : null,
  ].filter(Boolean).join(" · ");
  const decide = useMutation({
    mutationFn: (approve: boolean) => reviewListing(row.item_id, approve, approve ? null : note.trim()),
    onSuccess: (status) => {
      toast.success(status === "live" ? "Approved: it's for sale now." : "Rejected. The seller will see your reason.");
      void qc.invalidateQueries({ queryKey: ["declutter", "admin-pending"] });
    },
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  return (
    <li className="rounded-xl border border-border p-3 space-y-2">
      <div className="flex gap-2 overflow-x-auto">
        {row.photo_paths.map((p, i) => (
          <PhotoOpenButton key={p} onClick={() => openPhoto(i)} aria-label={`Open photo ${i + 1}`} className="block h-20 w-20 shrink-0 overflow-hidden rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <FallbackImg src={photoPublicUrl(p)} alt="" className="h-full w-full object-cover bg-muted" />
          </PhotoOpenButton>
        ))}
        {viewer}
      </div>
      <p className="font-semibold [overflow-wrap:anywhere]">{row.title} · {formatPrice(row.price_cents)}</p>
      <p className="text-xs text-muted-foreground">{row.area_label} · {whyWaiting(row)}</p>
      {facts ? <p className="text-xs text-muted-foreground" data-review-facts="">{facts}</p> : null}
      <p className="text-xs text-muted-foreground" data-review-seller="">
        {/* FTUD-297: admin People, like every other Declutter admin card. */}
        Seller: <a href={`/admin?view=people&user=${encodeURIComponent(row.seller_id)}`} className="link-standard">{row.seller_name ?? "their account"}</a>
        {" · "}{row.approved_listings === 1 ? "1 listing approved before" : `${row.approved_listings} listings approved before`}
      </p>
      {row.was_live ? <p className="text-xs font-medium" data-review-edited="">Edited after it went live</p> : null}
      {row.description && <p className="text-sm whitespace-pre-line [overflow-wrap:anywhere]">{row.description}</p>}
      {mine ? (
        <p className="text-sm font-medium" data-own-listing="">This is your own listing. Another admin must decide it.</p>
      ) : (
        <>
        <label className="block text-xs font-medium" htmlFor={`dcl-note-${row.item_id}`}>Reason, if you reject it (the seller sees this)</label>
        <Input
          id={`dcl-note-${row.item_id}`}
          className="w-full"
          maxLength={500}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => decide.mutate(false)} disabled={decide.isPending || !note.trim()}>
            Reject
          </Button>
          <Button onClick={() => decide.mutate(true)} disabled={decide.isPending}>Approve</Button>
        </div>
        </>
      )}
    </li>
  );
}

/**
 * FTUD-218 (12-11): on Admin > Declutter the page holds one "Show test accounts on this page" switch and passes it as
 * `showTest`; the card then shows no switch of its own (it used to quietly control five cards), only its subtitle.
 * "Show test listings" is held by the parent (AdminDeclutter) when it passes `showTest`, so the same switch also
 * shows test accounts' problems on the Declutter problems card (audit 1028 part 2, D2-4). Alone, the card holds it.
 */
export function DeclutterReviewCard({ showTest: shown, onShowTestChange }: { showTest?: boolean; onShowTestChange?: (on: boolean) => void } = {}) {
  const on = useFeature("declutter");
  const [ownShowTest, setOwnShowTest] = useState(false);
  const showTest = shown ?? ownShowTest;
  const setShowTest = onShowTestChange ?? setOwnShowTest;
  const pending = useQuery({
    // ["declutter", "admin-pending"] stays the prefix PendingItem invalidates after a decision.
    queryKey: ["declutter", "admin-pending", showTest ? "with-test" : "real-only"],
    queryFn: async () => (await fetchPendingForAdmin(showTest)) as PendingRow[],
    enabled: on,
  });
  if (!on) return null;
  return (
    <AdminCard
      title="Listings to review"
      subtitle={showTest
        ? "Test accounts' listings are included."
        : "Listings the automatic check flagged or could not check. Everything else goes live when posted."}
      action={shown === undefined ? (
        <label htmlFor="dcl-show-test" className="flex items-center gap-2 text-sm font-medium cursor-pointer">
          Show test accounts
          <Switch id="dcl-show-test" checked={showTest} onCheckedChange={setShowTest} />
        </label>
      ) : undefined}
    >
      {/* FTUD-212 (12-11): the reviewer had no list of what can't be sold. The same words sellers read (Terms, Help). */}
      <details className="mb-3 text-xs text-muted-foreground" data-review-not-allowed="">
        <summary className="cursor-pointer font-medium text-foreground">What's not allowed</summary>
        <p className="mt-1">{DECLUTTER_NOT_ALLOWED}</p>
        <a href={NOT_ALLOWED_HELP_PATH} className="link-standard">See it in Help</a>
      </details>
      {pending.isError ? (
        <p className="text-sm" role="alert">{declutterErrorMessage(pending.error)}</p>
      ) : pending.isLoading ? (
        <p className="text-sm text-muted-foreground" role="status">Loading…</p>
      ) : (pending.data ?? []).length === 0 ? (
        <p className="text-sm text-muted-foreground">Nothing waiting.</p>
      ) : (
        <ul className="space-y-3">
          {(pending.data ?? []).map((row) => <PendingItem key={row.item_id} row={row} />)}
        </ul>
      )}
    </AdminCard>
  );
}
