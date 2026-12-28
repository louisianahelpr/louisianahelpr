/**
 * One unit's people, inside its property's card: who asked to join (the landlord says if it is them, HOM-02), who lives
 * there by name with their rent, deposit and lease, and the invite links (HOM-41: a link is shown once, so it says to
 * share it now, and an unused one offers a new link).
 */
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { confirmTenant, endTenancy, inviteTenant, type HomePerson, type RentalProperty, type RentalUnit, type UnitTenancy } from "@/lib/rentals/api";
import { homeName, inviteUrl, rentalsErrorMessage } from "@/lib/rentals/copy";
import { copyToClipboard, shareNative } from "@/lib/nativeShare";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enHomes";
import { fmtDate, homeAnchor } from "./rentalsUi";
import { EndTenancyButton } from "./EndTenancyButton";
import { HomeChatButton } from "./HomeChatButton";
import { RentPanel } from "./RentPanel";
import { DepositPanel } from "./DepositPanel";
import { LeasePanel } from "./LeasePanel";

/** "Is Sam R. your tenant?" Nothing opens to them before yes; no closes the link for good, so it asks first. */
function JoinRequest({ person, onDone }: { person: HomePerson; onDone: () => void }) {
  const [refusing, setRefusing] = useState(false);
  const m = useMutation({
    mutationFn: (yes: boolean) => confirmTenant(person.tenancy_id, yes),
    onSuccess: () => {
      setRefusing(false);
      onDone();
    },
    onError: (e) => toast.error(rentalsErrorMessage(e)),
  });
  return (
    <div id={homeAnchor(person.tenancy_id)} className="scroll-mt-24 space-y-2 rounded-xl bg-muted px-3 py-3 text-sm" data-testid="join-request">
      <p className="font-semibold">{t("hm.join.ask", { name: person.name })}</p>
      <p className="text-xs text-muted-foreground">
        {t("hm.join.askBody", { home: homeName(person.label, person.unit_label), when: fmtDate(person.since) })}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" disabled={m.isPending} onClick={() => m.mutate(true)}>
          {t("hm.join.yes")}
        </Button>
        <Button type="button" size="sm" variant="outline" disabled={m.isPending} onClick={() => setRefusing(true)}>
          {t("hm.join.no")}
        </Button>
      </div>
      <BrandConfirmDialog
        open={refusing}
        onOpenChange={(o) => { if (!m.isPending) setRefusing(o); }}
        title={t("hm.join.noTitle", { name: person.name })}
        description={t("hm.join.noBody")}
        primaryLabel={m.isPending ? t("hm.working") : t("hm.join.noConfirm")}
        primaryTone="sienna"
        primaryDisabled={m.isPending}
        primaryHaptic="warning"
        onPrimary={(e) => {
          e.preventDefault();
          if (!m.isPending) m.mutate(false);
        }}
        secondaryLabel={t("hm.back")}
      />
    </div>
  );
}

function InviteLinkBox({ url }: { url: string }) {
  const copy = async () => {
    // The bare toast: a copy changes nothing on the screen, and toast.success is silent (toastPolicy).
    if (await copyToClipboard(url)) toast(t("hm.inv.copied"));
    else toast.error(t("hm.inv.copyFailed"));
  };
  return (
    <div className="space-y-2 rounded-lg bg-muted p-3 text-xs" data-testid="invite-link">
      <p className="font-medium">{t("hm.inv.sendNow")}</p>
      <code className="block break-all">{url}</code>
      <p className="text-muted-foreground">{t("hm.inv.once")}</p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" onClick={() => void shareNative({ title: t("hm.inv.shareTitle"), text: t("hm.inv.shareText"), url, dialogTitle: t("hm.inv.shareTitle") })}>
          {t("hm.inv.share")}
        </Button>
        <Button type="button" size="sm" variant="outline" onClick={() => void copy()}>
          {t("hm.inv.copy")}
        </Button>
      </div>
    </div>
  );
}

export function UnitTenants({ p, unit, tenancies, people, canInvite, onChange }: {
  p: RentalProperty; unit: RentalUnit; tenancies: UnitTenancy[]; people: HomePerson[]; canInvite: boolean; onChange: () => void;
}) {
  const [link, setLink] = useState<string | null>(null);
  // `replaces`: an unused invite whose link is gone. The new one is made first, so a refusal leaves the old one working.
  const invite = useMutation({
    mutationFn: async (replaces: string | null) => {
      const token = await inviteTenant(unit.id);
      if (replaces) await endTenancy(replaces);
      return token;
    },
    onSuccess: (token) => {
      setLink(inviteUrl(token));
      onChange();
    },
    onError: (e) => {
      toast.error(rentalsErrorMessage(e));
      onChange(); // identity_not_verified / ownership_not_approved: show the current state
    },
  });
  const mine = tenancies.filter((x) => x.unit_id === unit.id);
  const person = (id: string) => people.find((x) => x.tenancy_id === id);
  const invited = mine.filter((x) => x.status === "invited");
  return (
    <div className="space-y-2">
      {mine.filter((x) => x.status === "joining").map((x) => {
        const who = person(x.id);
        return who ? <JoinRequest key={x.id} person={who} onDone={onChange} /> : null;
      })}
      {mine.filter((x) => x.status === "active").map((x) => {
        const name = person(x.id)?.name ?? t("hm.yourTenant");
        return (
          <div key={x.id} id={homeAnchor(x.id)} className="scroll-mt-24 space-y-2 border-l-2 border-border pl-3" data-testid="unit-tenant">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="min-w-0 text-sm">
                <span className="block font-semibold">{name}</span>
                <span className="block text-xs text-muted-foreground">{t("hm.tenantSince", { when: fmtDate(x.accepted_at) })}</span>
              </span>
              <span className="flex flex-wrap gap-2">
                <HomeChatButton tenancyId={x.id} name={name} />
                <EndTenancyButton tenancyId={x.id} kind="end" onDone={onChange} />
              </span>
            </div>
            <RentPanel tenancyId={x.id} />
            <DepositPanel tenancyId={x.id} />
            <LeasePanel
              tenancyId={x.id}
              homeLabel={homeName(p.label, unit.label)}
              // HOM-11: the lease names the unit, not the whole building.
              prefill={{ home_address: `${homeName(p.street_address, unit.label)}, ${p.city}, LA ${p.zip_code}` }}
            />
          </div>
        );
      })}
      {invited.map((x) => {
        const over = new Date(x.invite_expires_at).getTime() < Date.now();
        return (
          <div key={x.id} className="flex flex-wrap items-center justify-between gap-2 pl-3 text-xs">
            <span className="text-muted-foreground">
              {over ? t("hm.inv.expired", { when: fmtDate(x.invite_expires_at) }) : t("hm.inv.unused", { when: fmtDate(x.invite_expires_at) })}
            </span>
            <span className="flex flex-wrap gap-2">
              {canInvite && (
                <Button type="button" size="sm" variant="outline" disabled={invite.isPending} onClick={() => invite.mutate(x.id)}>
                  {t("hm.inv.newLink")}
                </Button>
              )}
              <EndTenancyButton tenancyId={x.id} kind="cancel-invite" onDone={onChange} />
            </span>
          </div>
        );
      })}
      {link && <InviteLinkBox url={link} />}
      {!link && invited.length === 0 && (
        <Button type="button" size="sm" variant="outline" disabled={!canInvite || invite.isPending} onClick={() => invite.mutate(null)}>
          {t("hm.inv.invite")}
        </Button>
      )}
    </div>
  );
}
