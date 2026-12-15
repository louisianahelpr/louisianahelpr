/**
 * DEC-492 (deep audit 12-03): User detail > Declutter strikes. Declutter strikes come from automatic rules (missed
 * checkout, no-show, fake offer) and from admin decisions, and 3 lock the member out of Declutter for up to a year.
 * Admins had no way to see them or take a wrong one off. Each strike shows its reason, item, dates and appeal; an active
 * one has Remove with a reason the member reads (declutter_admin_remove_strike: admin only, never your own strike,
 * audited). Nothing shows for a member with no Declutter strikes, or before the read is on the server.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ban, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ErrorState } from "@/components/ui/ErrorState";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { strikeReasonWords } from "@/lib/declutter/strikeReasons";
import { fetchMemberStrikes, removeStrike } from "@/lib/declutter/strikeAppeals";
import "@/lib/i18n/enDeclSellTabs";

const day = (iso: string) => new Date(iso).toLocaleDateString();

export function DeclutterMemberStrikes({ userId }: { userId: string }) {
  const qc = useQueryClient();
  const [removing, setRemoving] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const q = useQuery({ queryKey: ["admin-declutter-member-strikes", userId], queryFn: () => fetchMemberStrikes(userId) });
  const remove = useMutation({
    mutationFn: (id: string) => removeStrike(id, note),
    onSuccess: async () => {
      toast("Strike removed. The member was told.");
      setRemoving(null);
      setNote("");
      await qc.invalidateQueries({ queryKey: ["admin-declutter-member-strikes", userId] });
      await qc.invalidateQueries({ queryKey: ["declutter", "admin-strike-appeals"] });
    },
    onError: (e) => toast.error(declutterErrorMessage(e)),
  });
  if (q.isError) return <ErrorState variant="inline" title="Couldn't load this member's Declutter strikes" body={declutterErrorMessage(q.error)} onRetry={() => void q.refetch()} />;
  const rows = q.data ?? [];
  if (q.isLoading || rows.length === 0) return null;
  const active = rows.filter((r) => r.active).length;
  return (
    <div className="space-y-2" data-testid="declutter-member-strikes">
      <p className="text-ds-10 uppercase tracking-wider text-muted-foreground font-medium flex items-center gap-1.5">
        <Ban className="w-3.5 h-3.5" /> Declutter strikes ({active} active of 3)
      </p>
      {rows.map((r) => (
        <div key={r.strike_id} className="rounded-ds-sm liquid-glass p-3 space-y-1.5" data-member-strike={r.strike_id}>
          <p className="text-ds-13 font-medium">{strikeReasonWords(r.reason)}</p>
          <p className="text-ds-11 text-muted-foreground break-words">
            {r.item_title ? `${r.item_title} · ` : ""}As {r.offender_side} · Given {day(r.given_at)} ·{" "}
            {r.removed_at ? `Removed ${day(r.removed_at)}` : r.active ? `Ends ${day(r.expires_at)}` : `Ended ${day(r.expires_at)}`}
          </p>
          {r.removed_note ? <p className="text-ds-11 text-muted-foreground break-words">Why removed: {r.removed_note}</p> : null}
          {r.appealed_at ? (
            <p className="text-ds-11 break-words">Appeal: "{r.appeal_note}" {r.appeal_decision ? `(${r.appeal_decision})` : "(waiting in Admin > Declutter)"}</p>
          ) : null}
          {r.active && removing !== r.strike_id ? (
            <Button variant="outline" size="sm" onClick={() => { setRemoving(r.strike_id); setNote(""); }}>Remove this strike</Button>
          ) : null}
          {removing === r.strike_id ? (
            <div className="space-y-2">
              <Textarea aria-label="Why you're removing it (the member reads it)" placeholder="Why (the member reads it)"
                value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} className="text-ds-13 resize-none" />
              <div className="flex gap-2">
                <Button variant="outline" size="sm" disabled={remove.isPending} onClick={() => setRemoving(null)}>Cancel</Button>
                <Button size="sm" disabled={remove.isPending || !note.trim()} onClick={() => remove.mutate(r.strike_id)}>
                  {remove.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" /> : null}
                  Remove strike
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      ))}
    </div>
  );
}
