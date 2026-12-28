/**
 * What a report kept of the thing reported, as it read when it was reported (the database copies it on insert, so it
 * stays even after the thing is edited or deleted): a message's words, a Declutter question with its answer (B48,
 * owner decision 10-31, App Store 1.2), or a Declutter review's stars and words (A3-75, audit 11-01). A question or
 * answer report also offers the take-down: "Remove Question" takes the whole entry off the listing, "Remove Answer"
 * only the seller's answer (declutter_admin_remove_question); a review report offers "Remove Review", which takes it
 * off the member's profile and out of their rating (declutter_admin_remove_review). The report resolves and the server
 * logs it. Q1948 (L46): a Shops review report offers the same "Remove Review" (shops_admin_remove_review), which
 * takes it off the shop's page and out of the shop's rating. Moved out of AdminReports.tsx (size ratchet).
 */
import { useState } from "react";
import { toast } from "sonner";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogDestructiveAction, DialogFooter, DialogHero, DialogSecondaryAction } from "@/components/ui/dialog";
import { removeReportedQuestion, removeReportedReview } from "@/lib/declutter/api";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { removeReportedShopReview } from "@/lib/shops/reviews";
import { splitCopyPhotos } from "./adminListing";
import { ListingPhotoRow } from "./AdminListingDialog";

const LABEL: Record<string, string> = {
  message: "Reported message: ",
  declutter_question: "Reported question: ",
  declutter_answer: "Reported answer: ",
  declutter_review: "Reported review: ",
  shop_review: "Reported shop review: ",
  // Q2209: a Homes chat message (20261106191100 keeps the listing headline and the words, never a name).
  home_talk_message: "Reported Homes message: ",
  declutter_talk_message: "Reported Declutter message: ",
  // DEC-573: a Declutter listing as it read when it was reported (20261210211000 keeps title, price, words, photos).
  declutter_item: "Reported listing: ",
};

type Part = "question" | "answer" | "review";
const DONE: Record<Part, string> = {
  question: "Question removed. The report is resolved.",
  answer: "Answer removed. The report is resolved.",
  review: "Review removed. The report is resolved.",
};

// DEC-575: each removal asks first, with the reason the author reads (SHO-439/SHO-467: a shop review's reviewer too).
const ASK: Record<Part, string> = {
  question: "Remove this question?",
  answer: "Remove this answer?",
  review: "Remove this review?",
};

export function ReportedCopy({ report, onDone, gone = false, shopId = null }: {
  report: { id: string; reported_type: string; reported_id: string; reported_content?: string | null; status: string };
  onDone: () => void;
  /** The question or review is already removed: nothing left to take down. */
  gone?: boolean;
  /** SHO-473: a Shops review's shop, so the admin can judge it in context. */
  shopId?: string | null;
}) {
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState<Part | null>(null);
  const [reason, setReason] = useState("");
  const label = LABEL[report.reported_type];
  if (!label || !report.reported_content) return null;
  const open = report.status !== "resolved" && report.status !== "dismissed";
  const isShopReview = report.reported_type === "shop_review";
  const isReview = report.reported_type === "declutter_review" || isShopReview;
  // Only a Declutter question, answer or review, or a Shops review, can be taken down from here; a message's copy is read-only.
  const isListing = report.reported_type === "declutter_item";
  const removable = (report.reported_type.startsWith("declutter_") && !isListing) || isShopReview;
  const copy = isListing ? splitCopyPhotos(report.reported_content) : { text: report.reported_content, photos: [] };
  const remove = async (part: Part) => {
    const why = reason.trim();
    if (!why) return;
    setBusy(true);
    try {
      if (part === "review" && isShopReview) await removeReportedShopReview(report.reported_id, report.id, why);
      else if (part === "review") await removeReportedReview(report.reported_id, report.id, why);
      else await removeReportedQuestion(report.reported_id, part, report.id, why);
      toast(DONE[part]);
      setAsking(null);
      onDone();
    } catch (err) {
      toast.error(declutterErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  const removeButton = (part: Part, text: string) => (
    <Button size="sm" variant="outline" className="text-destructive-ink hover:text-destructive-ink" disabled={busy} onClick={() => { setReason(""); setAsking(part); }}>
      {text}
    </Button>
  );
  return (
    <div className="space-y-2 rounded-ds-sm bg-muted/50 p-3 text-ds-11" data-reported-copy={report.reported_type}>
      <p className="whitespace-pre-wrap [overflow-wrap:anywhere]"><span className="font-semibold">{label}</span>{copy.text}</p>
      {copy.photos.length > 0 && <ListingPhotoRow paths={copy.photos} label="Photos when it was reported" />}
      {gone && removable && <p className="font-semibold">{isReview ? "This review was removed." : "This question was removed."}</p>}
      {isShopReview && shopId && (
        <Button size="sm" variant="outline" asChild>
          <Link to={`/shops/${shopId}`}>View Shop</Link>
        </Button>
      )}
      {removable && open && !gone && (
        <div className="flex flex-wrap gap-2">
          {isReview ? removeButton("review", "Remove Review") : (
            <>
              {report.reported_type === "declutter_answer" && removeButton("answer", "Remove Answer")}
              {removeButton("question", "Remove Question")}
            </>
          )}
        </div>
      )}
      <Dialog open={asking !== null} onOpenChange={(o) => { if (!o && !busy) setAsking(null); }}>
        <DialogContent role="alertdialog">
          <DialogHero title={asking ? ASK[asking] : ""} />
          <DialogDescription>
            {isShopReview
              ? "It comes off the shop's page and out of its rating, and can't be undone. We tell the reviewer and they read your reason."
              : `It comes off now and can't be undone. We tell the ${asking === "answer" ? "seller" : asking === "review" ? "reviewer" : "member who asked"} and they read your reason.`}
          </DialogDescription>
          <Textarea aria-label="Reason they read" value={reason} maxLength={500} rows={3} onChange={(e) => setReason(e.target.value)} />
          <DialogFooter>
            <DialogSecondaryAction disabled={busy}>Cancel</DialogSecondaryAction>
            <DialogDestructiveAction onClick={() => { if (asking) void remove(asking); }} disabled={busy || !reason.trim()}>
              {busy ? "Removing…" : "Remove"}
            </DialogDestructiveAction>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
