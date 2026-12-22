/**
 * JOB-110 / Q2444 (owner answer 1 on #3658): Stripe lets go of a card hold after
 * about a week, and one of $300 or more (or on a taxed kind) can only be placed
 * again by the poster. In its last two days the job page leads with "Confirm your
 * card"; the job stays listed meanwhile (card-hold-sweep asks once by notification).
 */
import "@/lib/i18n/enJobPoster";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { readCardReconfirmDue } from "@/lib/cardHoldRead";
import { EscrowCheckoutError, openCardReconfirm } from "@/lib/escrowCheckout";
import { useLanguage } from "@/lib/i18n/language";
import { report } from "@/lib/errorLogger";

type ReconfirmJob = { id: string; payment_status?: string | null; category?: string | null; tax_kind?: string | null; date_needed?: string | null };

export function useCardReconfirm(job: ReconfirmJob | undefined, isPoster: boolean) {
  const { t } = useLanguage();
  const held = isPoster && job?.payment_status === "held";
  const { data: due } = useQuery({
    queryKey: ["card-reconfirm-due", job?.id, job?.date_needed ?? null],
    queryFn: () => job ? readCardReconfirmDue(job) : false,
    enabled: held,
    staleTime: 60_000,
  });
  const open = useMutation({
    mutationFn: (id: string) => openCardReconfirm(id),
    onError: (err) => {
      if (!(err instanceof EscrowCheckoutError)) report(err, { tags: { source: "JobPage.cardReconfirm" } });
      toast.error(t("jp.confirmCardFailed"));
    },
  });
  if (!job || !held || !due) return { step: undefined, note: null };
  return {
    step: { label: open.isPending ? t("jp.confirmCardOpening") : t("jp.confirmCard"), go: () => open.mutate(job.id), disabled: open.isPending },
    note: (
      <div data-card-reconfirm="" className="rounded-2xl border border-border bg-card p-4">
        <p className="font-semibold text-foreground">{t("jp.confirmCardTitle")}</p>
        <p className="mt-1 text-sm text-muted-foreground">{t("jp.confirmCardBody")}</p>
      </div>
    ),
  };
}
