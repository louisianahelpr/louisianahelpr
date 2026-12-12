/**
 * DEC-577 (deep audit 12-03): the Problems card printed "Buyer: <name>. Seller: <name>." as plain text, so the admin
 * couldn't open either profile, see their Declutter strikes or ask either side anything before deciding. Each name now
 * opens the member's profile (a plain link, like the card's order link), each side shows its active Declutter strikes (declutter_admin_open_problems, 20261209205500),
 * and "Message buyer" / "Message seller" send an in-app note from our team that opens that side's own order tab.
 * FTUD-297: the name opens admin People (/admin?view=people&user=<id>), like Find an order and Held for review, so every
 * Declutter admin card sends a name to the same place.
 */
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHero, DialogPrimaryAction, DialogSecondaryAction } from "@/components/ui/dialog";
import { createNotification } from "@/lib/notifications";
import { ADMIN_DELETED_ACCOUNT_LABEL } from "@/lib/deletedPerson";
import type { AdminProblemDetail } from "@/lib/declutter/handover";

type Side = "buyer" | "seller";

function strikeWords(n: number | null | undefined): string | null {
  if (n == null) return null;
  return n === 0 ? "no Declutter strikes" : n === 1 ? "1 Declutter strike" : `${n} Declutter strikes`;
}

export function ProblemPeople({ d }: { d: AdminProblemDetail }) {
  const [to, setTo] = useState<Side | null>(null);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const person = (side: Side) => {
    const id = side === "buyer" ? d.buyer_id : d.seller_id;
    const name = (side === "buyer" ? d.buyer_name : d.seller_name) ?? null;
    return { id: id ?? null, name };
  };
  const send = async () => {
    const p = to ? person(to) : null;
    if (!to || !p?.id || !text.trim()) return;
    setSending(true);
    const { error } = await createNotification({
      user_id: p.id,
      title: "Message from our team",
      message: text.trim(),
      type: "info",
      link: `/declutter?tab=${to === "buyer" ? "buying" : "selling"}`,
    });
    setSending(false);
    if (error) {
      toast.error("Couldn't send that message. Try again.");
      return;
    }
    toast(`Sent to the ${to}.`);
    setTo(null);
    setText("");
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
      </p>
    );
  };
  const target = to ? person(to) : null;
  return (
    <div className="space-y-1">
      {line("buyer")}
      {line("seller")}
      <div className="flex flex-wrap gap-2 pt-1">
        <Button size="sm" variant="outline" disabled={!d.buyer_id} onClick={() => { setTo("buyer"); setText(""); }}>Message buyer</Button>
        <Button size="sm" variant="outline" disabled={!d.seller_id} onClick={() => { setTo("seller"); setText(""); }}>Message seller</Button>
      </div>
      <Dialog open={!!to} onOpenChange={(o) => { if (!o && !sending) setTo(null); }}>
        <DialogContent role="alertdialog">
          <DialogHero title={`Message the ${to ?? "member"}`} />
          <DialogBody>
            <p>{target?.name ?? "They"} gets this in the app, with a link to their order.</p>
          </DialogBody>
          <Textarea aria-label={`Message to the ${to ?? "member"}`} value={text} maxLength={1000} rows={4} onChange={(e) => setText(e.target.value)} />
          <DialogFooter>
            <DialogSecondaryAction disabled={sending}>Cancel</DialogSecondaryAction>
            <DialogPrimaryAction onClick={() => void send()} disabled={sending || !text.trim()}>
              {sending ? "Sending…" : "Send"}
            </DialogPrimaryAction>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
