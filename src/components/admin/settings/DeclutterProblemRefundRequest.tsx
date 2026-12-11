/**
 * DEC-244 (deep audit 12-03): the admin decided a refund without the refund request behind it. When the buyer asked
 * Louisiana Helpr to look after the seller said no, the problem kept only the new note: the request's reason, words and
 * photos were gone. When the sweep sent up a return the seller never confirmed, the drop-off photo and time weren't on
 * the card. declutter_admin_open_problems (20261209205500) now returns them, and this block shows them, with the
 * seller's answer. Photos are private (declutter-handover), signed and opened in the photo viewer.
 *
 * DEC-257: safetyFirst puts every safety report at the top of the queue, before the overdue ones.
 */
import { handoverPhotoUrl, type AdminProblem, type AdminProblemDetail } from "@/lib/declutter/handover";
import { SignedProblemPhoto } from "./SignedProblemPhoto";

const REASON: Record<string, string> = {
  not_as_described: "not as described",
  damaged: "damaged",
  not_received: "never got it",
};

const STATUS: Record<string, string> = {
  open: "waiting on the seller",
  offered: "the seller offered part back",
  returning: "the item is being returned",
  agreed: "settled",
  declined: "the seller said no",
  to_admin: "sent to us",
  withdrawn: "the buyer took it back",
};

const WAY: Record<string, string> = {
  drop_off: "the buyer drops it off",
  collect: "the seller collects it",
};

const when = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString() : null);

function Photo({ path, alt }: { path: string; alt: string }) {
  return <SignedProblemPhoto queryKey={["declutter", "problem-photo", path]} sign={() => handoverPhotoUrl(path)} alt={alt} />;
}

export function RefundRequestBlock({ d }: { d: AdminProblemDetail }) {
  if (!d.refund_note && !d.refund_status) return null;
  const photos = d.refund_photo_paths ?? [];
  const reason = d.refund_reason ? REASON[d.refund_reason] ?? d.refund_reason : null;
  const status = d.refund_status ? STATUS[d.refund_status] ?? d.refund_status : null;
  const dropped = when(d.return_dropped_off_at);
  return (
    <div className="space-y-2 rounded-lg bg-muted/50 p-3" data-admin-refund-request="">
      <p className="text-ds-11 font-semibold">Refund request{status ? ` · ${status}` : ""}</p>
      {d.refund_note ? (
        <p className="text-ds-13 whitespace-pre-line [overflow-wrap:anywhere]">
          <span className="font-medium">The buyer asked{reason ? ` (${reason})` : ""}:</span> {d.refund_note}
        </p>
      ) : null}
      {photos.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {photos.map((p, i) => <Photo key={p} path={p} alt={`The buyer's refund photo ${i + 1}`} />)}
        </div>
      ) : null}
      {d.refund_seller_note ? (
        <p className="text-ds-13 whitespace-pre-line [overflow-wrap:anywhere]"><span className="font-medium">The seller answered:</span> {d.refund_seller_note}</p>
      ) : null}
      {d.return_way || dropped || d.return_photo_path || d.returned_photo_path ? (
        <div className="space-y-1" data-admin-return-proof="">
          <p className="text-ds-13">
            Return: {d.return_way ? WAY[d.return_way] ?? d.return_way : "way not set"}.
            {dropped ? ` Handed back ${dropped}.` : " Not handed back yet."}
          </p>
          <div className="flex flex-wrap gap-2">
            {d.return_photo_path ? <Photo path={d.return_photo_path} alt="The buyer's return photo" /> : null}
            {d.returned_photo_path ? <Photo path={d.returned_photo_path} alt="The seller's photo of it back" /> : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** DEC-257: safety reports first (in the order they were in), then everything else as it was. */
export function safetyFirst(rows: AdminProblem[]): AdminProblem[] {
  return [...rows.filter((r) => r.reason === "safety"), ...rows.filter((r) => r.reason !== "safety")];
}
