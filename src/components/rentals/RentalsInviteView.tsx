/**
 * /rentals/invite/:token: a tenant opens their landlord's invite link (Q37). The page reads the link first (HOM-17), so
 * it names the home, the city and the landlord, or says at once that the link is dead. Joining asks the landlord to
 * confirm it is them (HOM-02); the home's address, rent and repairs open after that. The server checks the link again
 * (unused, unexpired, not the landlord's own) and the member gates (18+, not restricted).
 */
import { Link, useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import AppPage from "@/components/AppPage";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/ErrorState";
import { Skeleton } from "@/components/ui/skeleton";
import { acceptInvite, fetchInvite } from "@/lib/rentals/api";
import { homeName, rentalsErrorMessage } from "@/lib/rentals/copy";
import { useAgeGate } from "@/hooks/useAgeGate";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enHomes";
import "@/lib/i18n/enRentalsGate";
import { RentalsCard } from "./rentalsUi";

export default function RentalsInviteView() {
  const { token = "" } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { underAge } = useAgeGate();
  const invite = useQuery({ queryKey: ["rentals-invite", token], queryFn: () => fetchInvite(token), meta: { persist: false } });
  const m = useMutation({
    mutationFn: () => acceptInvite(token),
    // HOM-16: to Renting, at this home, where the next step is written out. Never to Browse.
    onSuccess: (id) => {
      void qc.invalidateQueries({ queryKey: ["rentals-home"] });
      navigate(`/rentals?tab=rent&home=${id}`, { replace: true });
    },
    onError: (e) => {
      toast.error(rentalsErrorMessage(e));
      void invite.refetch();
    },
  });
  const i = invite.data;
  const goHome = (id: string | null) => (id ? `/rentals?tab=rent&home=${id}` : "/rentals?tab=rent");
  return (
    <AppPage title={t("homes.gate.inviteTitle")} backTo="/rentals?tab=rent">
      {invite.isError ? (
        <ErrorState onRetry={() => void invite.refetch()} />
      ) : i === undefined ? (
        <div role="status" aria-label={t("hm.invite.loading")}>
          <Skeleton className="h-40 w-full rounded-2xl" aria-hidden />
        </div>
      ) : i?.state === "dead" ? (
        <RentalsCard title={t("hm.invite.deadTitle")}>
          <p className="text-sm">{t("hm.invite.deadBody")}</p>
          <Button asChild size="sm" variant="outline">
            <Link to="/rentals?tab=rent">{t("hm.invite.toRenting")}</Link>
          </Button>
        </RentalsCard>
      ) : i?.state === "own" ? (
        <RentalsCard title={homeName(i.label, i.unit_label)}>
          <p className="text-sm">{t("hm.invite.own")}</p>
          <Button asChild size="sm" variant="outline">
            <Link to="/rentals?tab=own">{t("hm.invite.toOwning")}</Link>
          </Button>
        </RentalsCard>
      ) : i?.state === "joined" || i?.state === "waiting" ? (
        <RentalsCard title={homeName(i.label, i.unit_label)}>
          <p className="text-sm">{i.state === "joined" ? t("hm.invite.joined") : t("hm.join.waiting", { name: i.landlord_name })}</p>
          <Button asChild size="sm">
            <Link to={goHome(i.tenancy_id)}>{t("hm.invite.toHome")}</Link>
          </Button>
        </RentalsCard>
      ) : (
        <RentalsCard title={i ? t("hm.invite.from", { name: i.landlord_name }) : t("hm.invite.fromLandlord")}>
          {i && <p className="font-semibold">{homeName(i.label, i.unit_label)}, {i.city}</p>}
          <p className="text-sm">{t("hm.invite.what")}</p>
          <p className="text-sm text-muted-foreground">{t("hm.invite.next")}</p>
          <Button type="button" size="sm" disabled={m.isPending || underAge} onClick={() => m.mutate()}>
            {m.isPending ? t("hm.invite.joining") : t("hm.invite.join")}
          </Button>
          {underAge && <p className="text-sm">{t("hm.invite.underAge")}</p>}
        </RentalsCard>
      )}
    </AppPage>
  );
}
