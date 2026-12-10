import { ID_VERIFIED_PILL_STYLE, IdVerifiedShield } from "@/components/profile/IdVerifiedPill";
import UserAvatar from "@/components/UserAvatar";
import { t as tl } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclSell";
import type { TaskView } from "@/lib/helprTasks/api";

/**
 * FTU-1275 / FTU-0998: the seller and the buyer see who is coming to their door once a Helpr has the delivery: photo,
 * first name, "ID verified" only when Stripe Identity says so (helpr_task_view never assumes it), truck or car, and
 * (DEC-207) how many deliveries they have finished and their star rating.
 * The seller is also told to check it's them before handing it over. The seller sees it until pickup, the buyer until
 * drop-off; nothing before a Helpr has it.
 */
export function HelprComing({ v, side }: { v: TaskView; side: "buyer" | "seller" }) {
  // The seller until the Helpr has it from them; the buyer until it reaches their door.
  if (!v.helpr_first_name || !(v.status === "accepted" || (side === "buyer" && v.status === "picked_up"))) return null;
  const vehicle = v.helpr_vehicle === "truck" ? tl("ddv.q319.truck") : v.helpr_vehicle === "car" ? tl("ddv.q319.car") : null;
  const n = v.helpr_deliveries_done;
  // DEC-207: how many deliveries they have finished, so a seller can tell a first-timer from a regular.
  const done = typeof n !== "number" ? null : n === 0 ? tl("ddv.q411.doneFirst") : n === 1 ? tl("ddv.q411.doneOne") : tl("ddv.q411.doneMany", { n });
  // DEC-207: their public star rating, the same one their profile shows. Nothing when they have no public review yet.
  const r = v.helpr_rating;
  const stars = r && r.count > 0 && Number.isFinite(Number(r.avg))
    ? tl(r.count === 1 ? "ddv.q411.starsOne" : "ddv.q411.stars", { rating: Number(r.avg).toFixed(1), n: r.count })
    : null;
  return (
    <div className="space-y-1" data-helpr-coming="">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-ds-13">
        <UserAvatar userId={null} src={v.helpr_avatar_url ?? null} name={v.helpr_first_name} pixelSize={32} className="h-8 w-8 shrink-0" aria-hidden />
        <span className="font-semibold text-foreground">{v.helpr_first_name}</span>
        {v.helpr_id_verified === true && (
          // Q987: ID verification's one form, the gold pill with the shield (IdVerifiedPill.tsx), its word in the reader's language.
          <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5" style={ID_VERIFIED_PILL_STYLE} data-helpr-id-verified="">
            <IdVerifiedShield className="h-3.5 w-3.5" />{tl("ddv.q319.idVerified")}
          </span>
        )}
        {vehicle && <span className="text-muted-foreground" data-helpr-vehicle="">· {vehicle}</span>}
        {done && <span className="text-muted-foreground" data-helpr-deliveries-done="">· {done}</span>}
        {stars && <span className="text-muted-foreground" data-helpr-rating="">· {stars}</span>}
      </div>
      {side === "seller" && v.status === "accepted" && (
        <p className="text-ds-13 text-muted-foreground" data-helpr-check-who="">{tl("ddv.q319.checkWho", { who: v.helpr_first_name })}</p>
      )}
    </div>
  );
}
