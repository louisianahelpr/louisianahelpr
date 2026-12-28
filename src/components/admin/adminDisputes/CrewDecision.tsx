import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { confirmConsequential } from "@/lib/toastPolicy";
import { requireBiometric } from "@/lib/biometricGate";
import { report } from "@/lib/errorLogger";
import { unwrap } from "@/lib/supabaseResult";
import { userFacingError } from "@/lib/userFacingError";
import { fetchCrewSides, type CrewSide } from "@/components/job-card/crewSidesData";
import { rpcErrorMessage } from "../adminRpcErrorCopy";
import type { DisputedJob } from "./types";

type Choice = "pay" | "refund";

/** One crew member as the decision needs them: their share, what the app recorded, and what each side said. */
export interface CrewDecisionMember {
  id: string;
  name: string;
  shareCents: number | null;
  arrived: "checked" | "said" | "no";
  done: boolean;
  /** The poster already confirmed this part: it is paid on its own day and can't be sent back. */
  confirmed: boolean;
  photos: number;
  reported: string | null;
  answer: string | null;
}

/** Nothing is picked for anyone who didn't mark their part done, or whose part the report is about. */
export function firstChoice(m: Pick<CrewDecisionMember, "confirmed" | "done" | "reported">): Choice | undefined {
  if (m.confirmed) return "pay";
  return m.done && !m.reported ? "pay" : undefined;
}

/** What the decision moves, in cents: the shares picked to pay, and the rest of the job price back to the poster. */
export function crewDecisionSums(budgetDollars: number, members: CrewDecisionMember[], picked: Record<string, Choice | undefined>) {
  const pay = members.reduce((sum, m) => sum + (picked[m.id] === "pay" ? m.shareCents ?? 0 : 0), 0);
  return { payCents: pay, backCents: Math.max(0, Math.round(budgetDollars * 100) - pay), undecided: members.filter((m) => !picked[m.id]).length };
}

const usd = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

async function fetchCrew(jobId: string): Promise<CrewDecisionMember[]> {
  const rows = unwrap(
    await supabase
      .from("group_job_helpers")
      .select("helper_id, slot_no, share_cents, helper_arrived_at, helper_arrival_verified_at, poster_confirmed_arrival_at, helper_completed_at, poster_confirmed_completion_at, proof_before_urls, proof_after_urls")
      .eq("job_id", jobId)
      .not("helper_id", "is", null)
      .order("slot_no", { ascending: true }),
  ) ?? [];
  const ids = rows.map((r) => r.helper_id as string);
  const people = ids.length ? unwrap(await supabase.from("profiles").select("user_id, full_name").in("user_id", ids)) ?? [] : [];
  const names = new Map(people.map((p) => [p.user_id, p.full_name]));
  const sides = new Map<string | null, CrewSide>((await fetchCrewSides(jobId)).map((s) => [s.helper_id, s]));
  return rows.map((r) => {
    const id = r.helper_id as string;
    const side = sides.get(id);
    return {
      id,
      name: names.get(id) || "Helpr",
      shareCents: r.share_cents,
      arrived: r.helper_arrival_verified_at || r.poster_confirmed_arrival_at ? "checked" : r.helper_arrived_at ? "said" : "no",
      done: !!r.helper_completed_at,
      confirmed: !!r.poster_confirmed_completion_at,
      photos: (r.proof_before_urls?.length ?? 0) + (r.proof_after_urls?.length ?? 0),
      reported: side?.report_words ?? null,
      answer: side?.answer ?? null,
    };
  });
}

const ARRIVED: Record<CrewDecisionMember["arrived"], string> = {
  checked: "Arrived, confirmed",
  said: "Said they arrived, not confirmed",
  no: "Never checked in",
};

/**
 * JWO-23 (review of 8858d68e05, F1): a crew's dispute, decided member by member. One Pay or Refund for each, nothing
 * picked for anyone who isn't marked done or who the report is about, and the sum before the tap.
 * rpc_decide_crew_dispute refuses a decision that leaves a member out; process-scheduled-payouts moves the money.
 */
export function CrewDecision({ job, disputeId, onCancel, onDecided }: {
  job: DisputedJob;
  disputeId: string | null;
  onCancel: () => void;
  onDecided: () => void;
}) {
  const crew = useQuery({ queryKey: ["admin-crew-decision", job.id], queryFn: () => fetchCrew(job.id), staleTime: 0 });
  const [picks, setPicks] = useState<Record<string, Choice>>({});
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  if (crew.isPending) return <p className="pt-2 border-t border-border text-ds-13 text-muted-foreground">Loading the crew…</p>;
  if (crew.isError || !disputeId) {
    return (
      <div className="pt-2 border-t border-border space-y-2">
        <p role="alert" className="text-ds-13 text-foreground">
          {crew.isError ? "Couldn’t load this crew. Nothing was decided." : "This dispute has no formal record, so it can’t be decided here."}
        </p>
        <Button size="sm" variant="outline" onClick={() => (crew.isError ? void crew.refetch() : onCancel())}>{crew.isError ? "Try again" : "Close"}</Button>
      </div>
    );
  }

  const members = crew.data;
  const picked: Record<string, Choice | undefined> = Object.fromEntries(members.map((m) => [m.id, m.confirmed ? "pay" : picks[m.id] ?? firstChoice(m)]));
  const { payCents, backCents, undecided } = crewDecisionSums(Number(job.budget ?? 0), members, picked);
  const allBack = undecided === 0 && members.every((m) => picked[m.id] === "refund");
  const ready = members.length > 0 && undecided === 0 && !allBack && note.trim().length > 0;

  const decide = async () => {
    if (saving || !ready) return;
    setSaving(true);
    try {
      // Face ID / Touch ID, as every other dispute decision that moves real money.
      const ok = await requireBiometric("Confirm this crew decision");
      if (!ok) return;
      const { error } = await supabase.rpc("rpc_decide_crew_dispute", {
        _dispute_id: disputeId,
        _decision_text: note.trim(),
        _refund_helper_ids: members.filter((m) => picked[m.id] === "refund").map((m) => m.id),
        _pay_helper_ids: members.filter((m) => picked[m.id] === "pay").map((m) => m.id),
      });
      if (error) {
        const known = rpcErrorMessage("rpc_decide_crew_dispute", error);
        if (!known) report(error, { tags: { source: "CrewDecision.decide" }, context: { job_id: job.id } });
        toast.error(known ?? userFacingError(error, "Couldn’t record that decision. Nothing was paid or refunded. Try again."));
        void crew.refetch();
        return;
      }
      confirmConsequential(`Decided. ${usd(payCents)} goes to Helprs and ${usd(backCents)} back to the poster in about 24 hours.`);
      onDecided();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="pt-2 border-t border-border space-y-3" data-crew-decision="">
      <p className="text-ds-13 font-medium text-foreground">Decide each Helpr’s share</p>
      {members.length === 0 && <p className="text-ds-13 text-muted-foreground">Nobody is on this crew. Use Quick: Refund Poster.</p>}
      {members.map((m) => (
        <fieldset key={m.id} className="rounded-ds-sm border border-border p-3 space-y-2" data-crew-decision-member={m.id}>
          <legend className="px-1 text-ds-13 font-semibold text-foreground">{m.name} · {m.shareCents == null ? "no share on file" : usd(m.shareCents)}</legend>
          <p className="text-ds-12 text-muted-foreground">
            {[ARRIVED[m.arrived], m.done ? "Marked done" : "Not marked done", `${m.photos} photo${m.photos === 1 ? "" : "s"}`, m.confirmed ? "Poster confirmed their work" : null].filter(Boolean).join(" · ")}
          </p>
          {m.reported && <p className="text-ds-12 text-foreground break-words"><span className="font-semibold">The report is about them:</span> “{m.reported}”</p>}
          {m.answer && <p className="text-ds-12 text-foreground break-words"><span className="font-semibold">They said:</span> “{m.answer}”</p>}
          {m.confirmed ? (
            <p className="text-ds-12 font-semibold text-foreground">Paid. The poster already confirmed this part, so it can’t be sent back.</p>
          ) : (
            <div className="flex gap-2">
              {(["pay", "refund"] as const).map((c) => (
                <Button
                  key={c}
                  type="button"
                  size="sm"
                  variant={picked[m.id] === c ? "default" : "outline"}
                  aria-pressed={picked[m.id] === c}
                  aria-label={c === "pay" ? `Pay ${m.name}` : `Refund ${m.name}'s share to the poster`}
                  className="flex-1"
                  disabled={saving}
                  onClick={() => setPicks((prev) => ({ ...prev, [m.id]: c }))}
                >
                  {c === "pay" ? "Pay" : "Refund"}
                </Button>
              ))}
            </div>
          )}
        </fieldset>
      ))}

      <div className="space-y-1.5">
        <Label htmlFor={`crew-note-${job.id}`} className="text-ds-12 font-medium">Decision note. The poster and the whole crew read it, so name nobody.</Label>
        <Textarea id={`crew-note-${job.id}`} value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={1000} disabled={saving}
          placeholder="What you looked at, and why each share goes where it goes." />
      </div>

      <div className="rounded-ds-sm bg-muted/40 p-3 text-ds-13 text-foreground" data-crew-decision-sum="" aria-live="polite">
        {undecided > 0 ? (
          <p>Choose Pay or Refund for {undecided === 1 ? "1 more Helpr" : `${undecided} more Helprs`}.</p>
        ) : allBack ? (
          <p>Every share goes back. Use Quick: Refund Poster for that.</p>
        ) : (
          <p className="tabular-nums">
            <span className="font-semibold">{usd(payCents)}</span> to Helprs, before our fee. <span className="font-semibold">{usd(backCents)}</span> of the {usd(Math.round(Number(job.budget ?? 0) * 100))} job price back to the poster, less the card cost.
          </p>
        )}
        <p className="mt-1 text-ds-12 text-muted-foreground">The money moves about 24 hours after you decide.</p>
      </div>

      <div className="flex gap-2">
        <Button size="sm" variant="ghost" className="shrink-0" onClick={onCancel} disabled={saving}>Cancel</Button>
        <Button size="sm" className="flex-1 sm:flex-none" onClick={() => void decide()} disabled={saving || !ready}>{saving ? "Saving…" : "Record decision"}</Button>
      </div>
    </div>
  );
}
