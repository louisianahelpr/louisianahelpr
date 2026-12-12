/**
 * FTUD-63 (first-time-user Declutter audit 12-11): before this no admin screen showed who manages whose Declutter
 * items, or let an admin end it, so "my manager kept my money" was a dead end. The member page's Managers section lists
 * every grant where this member is the seller or the manager (who, the share, since when, how it ended) and ends an
 * offered or active one with a reason. The server (declutter_admin_member_managers / declutter_admin_end_manager_grant,
 * 20261212024256) checks admin itself, refuses an admin who is one of the two people, writes admin_audit_log and tells
 * both people. Sales already paid keep their locked share. Hidden when the member has no grants, and before the read is
 * on the server.
 */
import { useState } from "react";
import { Users, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ReportErrorScreen } from "@/components/ui/ReportErrorScreen";
import { endManagerGrant, fetchMemberManagers, type MemberManagerGrant } from "@/lib/declutter/adminShipping";
import { formatPrice } from "@/lib/declutter/formatPrice";
import { declutterErrorMessage } from "@/lib/declutter/errors";

const STATUS_WORDS: Record<string, string> = {
  offered: "Asked, not answered yet",
  active: "Active",
  declined: "Said no",
  withdrawn: "Offer taken back",
  ended: "Ended",
};

const shareWords = (g: MemberManagerGrant) =>
  g.share_type === "percent" ? `${g.share_pct ?? 0}% of each sale` : `${formatPrice(g.share_cents ?? 0)} per item sold`;

export function DeclutterManagers({ userId }: { userId: string }) {
  const qc = useQueryClient();
  const key = ["admin-declutter-managers", userId];
  const list = useQuery({ queryKey: key, queryFn: () => fetchMemberManagers(userId) });
  const [ending, setEnding] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  const end = async (grantId: string) => {
    const why = note.trim();
    if (!why) return void toast.error("Say why you're ending it first.");
    setSaving(true);
    try {
      await endManagerGrant(grantId, why);
    } catch (err) {
      setSaving(false);
      toast.error(declutterErrorMessage(err));
      return;
    }
    setSaving(false);
    toast("Ended. Both of them were told.");
    setEnding(null);
    setNote("");
    void qc.invalidateQueries({ queryKey: key });
  };

  if (list.isError) {
    return (
      <div>
        <ReportErrorScreen source="DeclutterManagers" title="Couldn't load this member's Declutter managers." />
        <p className="text-ds-11 text-destructive-ink">Couldn't load this member's Declutter managers.</p>
      </div>
    );
  }
  if (list.isPending || !list.data || list.data.length === 0) return null;
  return (
    <div className="space-y-2" data-testid="declutter-managers">
      <p className="text-ds-10 uppercase tracking-wider text-muted-foreground font-medium flex items-center gap-1.5">
        <Users className="w-3.5 h-3.5" /> Managers (Declutter)
      </p>
      {list.data.map((g) => {
        const live = g.status === "offered" || g.status === "active";
        return (
          <div key={g.grant_id} className="rounded-ds-sm liquid-glass p-3 space-y-2" data-manager-grant={g.grant_id}>
            <p className="text-ds-13 font-medium">
              {g.role === "managed_by" ? "Managed by " : "Manages items for "}
              <a href={`/admin?view=people&user=${encodeURIComponent(g.other_id)}`} className="link-standard">{g.other_name}</a>
            </p>
            <p className="text-ds-11 text-muted-foreground">
              {STATUS_WORDS[g.status] ?? g.status} · {shareWords(g)} · since {new Date(g.since).toLocaleDateString()}
              {g.ended_at ? ` · ended ${new Date(g.ended_at).toLocaleDateString()}` : ""}
            </p>
            {live && ending !== g.grant_id ? (
              <Button variant="outline" size="sm" onClick={() => { setEnding(g.grant_id); setNote(""); }}>End</Button>
            ) : null}
            {ending === g.grant_id ? (
              <div className="space-y-2">
                <p className="text-ds-11">The manager loses access right away. Sales already paid still go through with their share.</p>
                <Textarea aria-label="Why you're ending it" placeholder="Why (for example: the seller says the manager kept their money)" value={note}
                  maxLength={500} onChange={(e) => setNote(e.target.value)} className="text-ds-13 resize-none" />
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" disabled={saving} onClick={() => setEnding(null)}>Cancel</Button>
                  <Button size="sm" disabled={saving} onClick={() => void end(g.grant_id)}>
                    {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" /> : null}
                    End it
                  </Button>
                </div>
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
