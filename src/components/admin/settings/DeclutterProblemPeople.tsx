/**
 * DEC-577 (deep audit 12-03): the Problems card printed "Buyer: <name>. Seller: <name>." as plain text, so the admin
 * couldn't open either profile, see their Declutter strikes or ask either side anything before deciding. Each name now
 * opens the member's profile (a plain link, like the card's order link), each side shows its active Declutter strikes (declutter_admin_open_problems, 20261209205500),
 * and "Message buyer" / "Message seller" send an in-app note from our team that opens that side's own order tab.
 * FTUD-297: the name opens admin People (/admin?view=people&user=<id>), like Find an order and Held for review, so every
 * Declutter admin card sends a name to the same place.
 */
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { AdminMessageUserDialog } from "@/components/admin/AdminMessageUserDialog";
import { teamThreadLink } from "@/lib/teamThread";
import { orderCode } from "@/lib/declutter/adminProblemWords";
import { ADMIN_DELETED_ACCOUNT_LABEL } from "@/lib/deletedPerson";
import type { AdminProblemDetail } from "@/lib/declutter/handover";

type Side = "buyer" | "seller";

function strikeWords(n: number | null | undefined): string | null {
  if (n == null) return null;
  return n === 0 ? "no Declutter strikes" : n === 1 ? "1 Declutter strike" : `${n} Declutter strikes`;
}

/**
 * FTUD-206 (12-11): "Message buyer/seller" wrote a one-way bell notice nobody could answer, and nothing kept it. It now
 * opens AdminMessageUserDialog: the two-way "Louisiana Helpr Team" thread in Messages (admin_send_team_message, which
 * also logs it), starting "About your Declutter order HLP-…:". Each side's thread is linked on the problem, so every
 * admin sees what was said and any answer.
 */
export function ProblemPeople({ d, orderId }: { d: AdminProblemDetail; orderId?: string }) {
  const [to, setTo] = useState<Side | null>(null);
  const person = (side: Side) => {
    const id = side === "buyer" ? d.buyer_id : d.seller_id;
    const name = (side === "buyer" ? d.buyer_name : d.seller_name) ?? null;
    return { id: id ?? null, name };
  };
  const line = (side: Side) => {
    const p = person(side);
    const strikes = strikeWords(side === "buyer" ? d.buyer_strikes : d.seller_strikes);
    return (
      <p className="text-ds-13 text-muted-foreground" data-problem-person={side}>
        {side === "buyer" ? "Buyer: " : "Seller: "}
        {p.id && p.name ? (
          <a href={`/admin?view=people&user=${encodeURIComponent(p.id)}`} className="link-standard">{p.name}</a>
        ) : (p.name ?? ADMIN_DELETED_ACCOUNT_LABEL)}
        {strikes ? `, ${strikes}` : ""}
        {p.id ? <>{" · "}<a href={teamThreadLink(p.id)} className="link-standard" data-team-thread={side}>Team messages</a></> : null}
      </p>
    );
  };
  const target = to ? person(to) : null;
  return (
    <div className="space-y-1">
      {line("buyer")}
      {line("seller")}
      <div className="flex flex-wrap gap-2 pt-1">
        <Button size="sm" variant="outline" disabled={!d.buyer_id} onClick={() => setTo("buyer")}>Message buyer</Button>
        <Button size="sm" variant="outline" disabled={!d.seller_id} onClick={() => setTo("seller")}>Message seller</Button>
      </div>
      {target?.id ? (
        <AdminMessageUserDialog
          profile={{ user_id: target.id, full_name: target.name }}
          initialText={orderId ? `About your Declutter order ${orderCode(orderId)}:` : "About your Declutter order:"}
          onClose={() => setTo(null)}
        />
      ) : null}
    </div>
  );
}
