/**
 * DEC-492 (deep audit 12-03): Admin > Declutter "Strike appeals". The Terms promise each Declutter strike one appeal and
 * that an admin removes or keeps it; nothing was built, and a member locked out at 3 strikes by a wrong one could only
 * be helped with SQL. Each row is one appeal waiting (declutter_admin_strike_appeals, admin only, test accounts only
 * with the page switch): who, why the strike was given, their note and photo, and how many strikes they have now.
 *   Remove the strike   declutter_admin_decide_strike_appeal 'removed': the strike stops counting at once.
 *   Keep it             'kept': it stays.
 * Both need a note, which the member reads in the notice they get. The server refuses an admin's own strike and logs
 * every decision. Removing any strike without an appeal is on the member's page (User detail > Declutter strikes).
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { orderWhen } from "@/lib/declutter/timeLeft";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { handoverPhotoUrl } from "@/lib/declutter/handover";
import { strikeReasonWords } from "@/lib/declutter/strikeReasons";
import { decideStrikeAppeal, fetchStrikeAppeals, type StrikeAppeal } from "@/lib/declutter/strikeAppeals";
import { ADMIN_DELETED_ACCOUNT_LABEL } from "@/lib/deletedPerson";
import { useAuthReady } from "@/hooks/useAuthReady";
import { AdminCard } from "../AdminViewShell";
import { SignedProblemPhoto } from "./SignedProblemPhoto";
import "@/lib/i18n/enDeclSellTabs";

function AppealRow({ a, busy, onDecide }: { a: StrikeAppeal; busy: boolean; onDecide: (decision: "kept" | "removed", note: string) => void }) {
  const { user } = useAuthReady();
  const [note, setNote] = useState("");
  const mine = !!user?.id && user.id === a.user_id;
  const noteId = `strike-appeal-note-${a.strike_id}`;
  return (
    <li data-strike-appeal={a.strike_id} className="space-y-2 rounded-lg border p-3 text-sm">
      <p className="font-semibold [overflow-wrap:anywhere]">{a.member_name ?? ADMIN_DELETED_ACCOUNT_LABEL} ({a.offender_side})</p>
      <p className="[overflow-wrap:anywhere]">
        Strike: {strikeReasonWords(a.reason)}{a.item_title ? ` Item: "${a.item_title}".` : ""} Given {orderWhen(a.given_at)}.
      </p>
      <p className="text-muted-foreground">They have {a.active_strikes} of 3 strikes now. Appealed {orderWhen(a.appealed_at)}.</p>
      <p className="whitespace-pre-wrap rounded-md bg-muted/50 p-2 [overflow-wrap:anywhere]">"{a.appeal_note}"</p>
      {a.appeal_photo_path && <SignedProblemPhoto queryKey={["declutter", "strike-appeal-photo", a.appeal_photo_path]} sign={() => handoverPhotoUrl(a.appeal_photo_path!)} alt="The member's appeal photo" />}
      {mine ? (
        <p className="font-medium">This is your own strike, so another admin has to decide it.</p>
      ) : (
        <>
          <label htmlFor={noteId} className="block text-xs font-medium">Your answer (the member reads it)</label>
          <Textarea id={noteId} value={note} maxLength={1000} rows={2} onChange={(e) => setNote(e.target.value)} className="text-ds-13" />
          <div className="flex flex-wrap gap-1.5">
            <Button size="sm" variant="outline" disabled={busy || !note.trim()} onClick={() => onDecide("removed", note)}>Remove the strike</Button>
            <Button size="sm" variant="outline" disabled={busy || !note.trim()} onClick={() => onDecide("kept", note)}>Keep it</Button>
          </div>
          {!note.trim() && <p className="text-ds-12 text-muted-foreground">Write an answer first.</p>}
        </>
      )}
    </li>
  );
}

export function DeclutterStrikeAppealsCard({ includeTest = false }: { includeTest?: boolean }) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["declutter", "admin-strike-appeals", includeTest ? "with-test" : "real-only"],
    queryFn: () => fetchStrikeAppeals(includeTest),
  });
  const decide = useMutation({
    mutationFn: (v: { id: string; decision: "kept" | "removed"; note: string }) => decideStrikeAppeal(v.id, v.decision, v.note),
    onSuccess: async (_r, v) => {
      toast(v.decision === "removed" ? "Strike removed. The member was told." : "Strike kept. The member was told.");
      await qc.invalidateQueries({ queryKey: ["declutter", "admin-strike-appeals"] });
    },
    onError: (e) => toast.error(declutterErrorMessage(e)),
  });
  // Before the read is on the server the card stays hidden.
  if (q.data === null) return null;
  return (
    <AdminCard title="Strike appeals" subtitle="Members can appeal each Declutter strike once. Read their note, then remove the strike or keep it. They are told your answer.">
      {q.isError ? (
        <p className="text-sm" role="alert">{declutterErrorMessage(q.error)}</p>
      ) : q.isLoading ? (
        <p className="text-sm text-muted-foreground" role="status">Loading…</p>
      ) : (q.data ?? []).length === 0 ? (
        <p className="text-sm text-muted-foreground">No strike appeals waiting.</p>
      ) : (
        <ul className="space-y-3">
          {(q.data ?? []).map((a) => (
            <AppealRow key={a.strike_id} a={a} busy={decide.isPending} onDecide={(decision, note) => decide.mutate({ id: a.strike_id, decision, note })} />
          ))}
        </ul>
      )}
    </AdminCard>
  );
}
