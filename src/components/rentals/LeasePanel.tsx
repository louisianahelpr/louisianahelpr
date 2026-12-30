/**
 * Homes lease (owner D4: our Louisiana template only, approved as written; 20261019110137).
 *
 *   Landlord: "Write the lease" opens the form (LeaseEditor.tsx). A sent lease can be taken back to change
 *             it. A tenant's change request shows on the draft. Deleting a draft asks first (HOM-06).
 *   Tenant:   once sent, "Read and sign": the whole lease, a tick for each initialed clause, agreement to
 *             sign electronically, a typed name. Or "Ask for changes" with a note. The sheet signs the
 *             version it opened with; if the landlord changes the lease meanwhile, the sheet says so and
 *             starts over on the new words (lead review #7).
 *   Everyone: a lease that names two adults or more is signed by each in their own account, and counts as signed only then
 *             (HOM-10). Until then both sides read who has signed and who hasn't.
 *   Both:     every signed lease stays on the tenancy, live or ended, and in SignedLeases (below) after
 *             the tenancy is gone: read it, download the PDF (its fingerprint re-checked first, #5).
 */
import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { ErrorState } from "@/components/ui/ErrorState";
import { Textarea } from "@/components/ui/textarea";
import { Sheet, SheetContent, SheetFooter, SheetHero, SheetPrimaryAction, SheetSecondaryAction } from "@/components/ui/sheet";
import { rentalsErrorMessage } from "@/lib/rentals/copy";
import { report } from "@/lib/errorLogger";
import type { LeaseFields } from "@/lib/rentals/leaseTemplate";
import {
  discardLease,
  fetchLease,
  isOpenLease,
  requestLeaseChanges,
  signLease,
  verifiedLeaseSections,
  withdrawLease,
  type OpenLease,
  type SignedLease,
} from "@/lib/rentals/lease";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enHomes";
import { LeaseText, MY_LEASES_KEY, ReadSigned, SignedRow, dayOf } from "./LeaseSigned";
import { LeaseEditor, SignBlock, leaseKey, ticked, type LeaseEditorHandle } from "./LeaseEditor";

export { SignedLeases, downloadLease } from "./LeaseSigned";

/** The EPA pamphlet a tenant of a pre-1978 home gets before signing (40 CFR 745.107). */
const EPA_PAMPHLET = "https://www.epa.gov/lead/protect-your-family-lead-your-home-real-estate-disclosure";

/** The adults a sent lease still waits for (HOM-10), as the lease has their names. */
const stillToSign = (l: OpenLease): string[] => (l.adults ?? []).filter((a) => !(l.signed_by ?? []).some((s) => s.name === a));

/** The tenant reads and signs, or asks for changes. `lease` is the version the sheet opened with. */
function LeaseSign({ tenancyId, lease, onClose }: { tenancyId: string; lease: OpenLease; onClose: () => void }) {
  const qc = useQueryClient();
  const fields = lease.fields;
  // The words this sheet shows, rendered once, and their fingerprint checked against the one the landlord
  // signed before Sign can be pressed (lead review round 3 M1b, L7).
  const verified = useQuery({ queryKey: ["rent-lease-verified", lease.id, lease.sent_at, lease.body_sha256], queryFn: () => verifiedLeaseSections(lease) });
  const sections = verified.data?.ok ? verified.data.sections : null;
  const mismatch = verified.data !== undefined && !verified.data.ok && verified.data.reason === "mismatch";
  useEffect(() => {
    if (mismatch) report(new Error("lease fingerprint mismatch"), { severity: "error", tags: { source: "rentalsLease.signHash" }, context: { lease_id: lease.id } });
  }, [mismatch, lease.id]);
  const [ticks, setTicks] = useState<Record<string, boolean>>({});
  const [consent, setConsent] = useState(false);
  const [name, setName] = useState("");
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState("");
  const refresh = () => void qc.invalidateQueries({ queryKey: leaseKey(tenancyId) });
  const initials = ticked(fields, ticks);
  const waiting = stillToSign(lease);
  const sign = useMutation({
    mutationFn: () => signLease(lease, lease.body_sha256 as string, name, consent, initials.keys),
    onSuccess: () => {
      // HOM-10: the last adult's signature makes it a signed lease, not this one, while others are left.
      toast(t(waiting.length > 1 ? "hm.lease.youSignedToast" : "hm.lease.signedToast"));
      refresh();
      void qc.invalidateQueries({ queryKey: MY_LEASES_KEY });
      onClose();
    },
    onError: (e) => {
      toast.error(rentalsErrorMessage(e));
      // Any refusal refetches the lease: if it moved, signed or went, the sheet's notice takes over (round 3 M2).
      refresh();
    },
  });
  const ask = useMutation({
    mutationFn: () => requestLeaseChanges(lease.id, note),
    onSuccess: () => {
      toast(t("hm.lease.askSent"));
      refresh();
      onClose();
    },
    onError: (e) => {
      toast.error(rentalsErrorMessage(e));
      refresh();
    },
  });
  if (verified.isPending) return <div className="h-40 animate-pulse rounded-lg bg-muted" role="status" aria-label={t("hm.lease.loading")} />;
  if (verified.isError) return <p className="text-sm">{t("hm.lease.openFailed")}</p>;
  if (!sections) {
    return verified.data && !verified.data.ok && verified.data.reason === "mismatch" ? (
      <p role="alert" className="rounded-lg bg-muted p-3 text-sm" data-testid="lease-record-mismatch">
        {t("hm.lease.mismatch")}
      </p>
    ) : (
      <p className="text-sm">{t("hm.lease.newerApp")}</p>
    );
  }
  const ready = consent && name.trim().length >= 2 && initials.all;
  return (
    <div className="space-y-4">
      <p className="text-xs text-muted-foreground">
        {t("hm.lease.landlordSigned", { name: lease.landlord_signed_name ?? "", when: dayOf(lease.landlord_signed_at) })}
      </p>
      <p className="text-xs text-muted-foreground">{t("hm.lease.inEnglish")}</p>
      {fields.built_before_1978 === true && (
        <p className="text-xs">
          {t("hm.lease.before1978")}{" "}
          <a className="underline" href={EPA_PAMPHLET} target="_blank" rel="noreferrer">
            {t("hm.lease.pamphlet")}
          </a>
          .
        </p>
      )}
      <div className="max-h-[45dvh] overflow-y-auto rounded-lg border border-border p-3">
        <LeaseText sections={sections} />
      </div>
      {asking ? (
        <div className="space-y-2">
          <label htmlFor="lease-change-note" className="text-sm font-medium">
            {t("hm.lease.whatChange")}
          </label>
          <Textarea id="lease-change-note" value={note} maxLength={1000} rows={3} onChange={(e) => setNote(e.target.value)} />
          <SheetFooter>
            <SheetSecondaryAction type="button" onClick={() => setAsking(false)}>
              {t("hm.back")}
            </SheetSecondaryAction>
            <SheetPrimaryAction type="button" disabled={ask.isPending || note.trim().length < 3} onClick={() => ask.mutate()}>
              {ask.isPending ? t("hm.req.sending") : t("hm.rent.sendToLandlord")}
            </SheetPrimaryAction>
          </SheetFooter>
        </div>
      ) : (
        <>
          {(lease.adults?.length ?? 0) > 1 && (
            <p className="rounded-lg bg-muted p-2 text-xs" data-testid="lease-each-adult">
              {t("hm.lease.eachAdult", { names: (lease.adults ?? []).join(", ") })}
            </p>
          )}
          <SignBlock fields={fields} ticks={ticks} setTicks={setTicks} consent={consent} setConsent={setConsent} name={name} setName={setName} nameId="lease-tenant-name" />
          <SheetFooter>
            <SheetSecondaryAction type="button" onClick={() => setAsking(true)}>
              {t("hm.lease.ask")}
            </SheetSecondaryAction>
            <SheetPrimaryAction type="button" disabled={sign.isPending || !ready} onClick={() => sign.mutate()}>
              {sign.isPending ? t("hm.lease.signing") : t("hm.lease.sign")}
            </SheetPrimaryAction>
          </SheetFooter>
        </>
      )}
    </div>
  );
}

export function LeasePanel({ tenancyId, homeLabel, prefill }: { tenancyId: string; homeLabel: string; prefill?: LeaseFields }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: leaseKey(tenancyId), queryFn: () => fetchLease(tenancyId) });
  const [sheet, setSheet] = useState<null | "edit" | { sign: OpenLease } | { read: SignedLease }>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const editor = useRef<LeaseEditorHandle>(null);
  const refresh = () => void qc.invalidateQueries({ queryKey: leaseKey(tenancyId) });
  const withdraw = useMutation({
    mutationFn: (id: string) => withdrawLease(id),
    onSuccess: () => {
      toast(t("hm.lease.takenBack"));
      refresh();
    },
    onError: (e) => toast.error(rentalsErrorMessage(e)),
  });
  const discard = useMutation({
    mutationFn: (id: string) => discardLease(id),
    onSuccess: () => {
      setDeleting(null);
      refresh();
    },
    onError: (e) => {
      setDeleting(null);
      toast.error(rentalsErrorMessage(e));
    },
  });
  if (q.isError) return <ErrorState variant="inline" title={t("hm.lease.loadFailed")} onRetry={() => void q.refetch()} />;
  // null: not deployed yet (round 2 #4): nothing, never a guessed side.
  if (!q.data) return null;
  const r = q.data;
  const open = r.open;
  const landlord = r.side === "landlord";
  // An ended tenancy shows only what was signed.
  if (r.tenancy_status === "ended" && r.signed.length === 0) return null;
  // Lead review #7: the sheet signs the version it opened with; a different one now is a changed lease.
  const signing = sheet !== null && typeof sheet === "object" && "sign" in sheet ? sheet.sign : null;
  // Round 3 M3: the lease this sheet opened is now signed (a double tap, or a lost reply): say so.
  const signedNow = signing !== null ? r.signed.find((l) => l.id === signing.id) ?? null : null;
  // The same for a lease others still have to sign: this person's part is done.
  const mineDone = signing !== null && !signedNow && isOpenLease(open) && open.id === signing.id && open.you_signed === true;
  const changed =
    signing !== null &&
    !signedNow &&
    !mineDone &&
    (!isOpenLease(open) ||
      open.id !== signing.id ||
      open.status !== "sent" ||
      open.sent_at !== signing.sent_at ||
      open.body_sha256 !== signing.body_sha256 ||
      open.template_version !== signing.template_version);
  // HOM-44: the X, a tap outside and a swipe all go through the form's own Close, which saves first.
  const closeSheet = () => (sheet === "edit" && editor.current ? editor.current.close() : setSheet(null));

  return (
    <section className="space-y-2 border-t border-border pt-3" aria-label={t("hm.lease.lease")}>
      <p className="text-sm font-medium">{t("hm.lease.lease")}</p>
      {r.signed.map((l) => (
        <SignedRow key={l.id} l={l} homeLabel={homeLabel} onRead={() => setSheet({ read: l })} />
      ))}
      {r.tenancy_status === "active" &&
        (landlord ? (
          !isOpenLease(open) && r.on_lease_with ? (
            <p className="text-xs text-muted-foreground" data-testid="lease-on-another-card">
              {t("hm.lease.onAnother", { when: dayOf(r.on_lease_with.sent_at), names: r.on_lease_with.adults.join(", ") })}
            </p>
          ) : !isOpenLease(open) ? (
            <div className="space-y-2">
              {r.signed.length === 0 && <p className="text-xs text-muted-foreground">{t("hm.lease.useOurs")}</p>}
              <Button type="button" size="sm" variant="outline" onClick={() => setSheet("edit")}>
                {r.signed.length === 0 ? t("hm.lease.write") : t("hm.lease.writeNew")}
              </Button>
            </div>
          ) : open.status === "draft" ? (
            <div className="space-y-1">
              {open.change_request && <p className="rounded-lg bg-muted p-2 text-xs">{t("hm.lease.tenantAsked", { what: open.change_request })}</p>}
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-muted-foreground">{t("hm.lease.draftOf", { when: dayOf(open.updated_at) })}</span>
                <span className="flex shrink-0 gap-1">
                  <Button type="button" size="sm" variant="ghost" onClick={() => setDeleting(open.id)}>
                    {t("hm.lease.delete")}
                  </Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => setSheet("edit")}>
                    {t("hm.lease.continue")}
                  </Button>
                </span>
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-muted-foreground">
                {(open.adults?.length ?? 0) > 1
                  ? t("hm.lease.sentOnAll", { when: dayOf(open.sent_at), names: stillToSign(open).join(", ") })
                  : t("hm.lease.sentOn", { when: dayOf(open.sent_at) })}
              </span>
              <Button type="button" size="sm" variant="outline" disabled={withdraw.isPending} onClick={() => withdraw.mutate(open.id)}>
                {t("hm.lease.takeBack")}
              </Button>
            </div>
          )
        ) : !open ? (
          r.signed.length === 0 && <p className="text-xs text-muted-foreground">{t("hm.lease.noneTenant")}</p>
        ) : !isOpenLease(open) || open.status === "draft" ? (
          <p className="text-xs text-muted-foreground">
            {open.change_request ? t("hm.lease.youAsked", { what: open.change_request }) : t("hm.lease.preparing")}
          </p>
        ) : open.you_signed ? (
          <p className="text-xs text-muted-foreground" data-testid="lease-waiting-others">{t("hm.lease.youSigned", { names: stillToSign(open).join(", ") })}</p>
        ) : (
          <div className="flex items-center justify-between gap-2 text-sm">
            <span className="font-medium">{t("hm.lease.ready")}</span>
            <Button type="button" size="sm" onClick={() => setSheet({ sign: open })}>
              {t("hm.lease.readSign")}
            </Button>
          </div>
        ))}
      <BrandConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => { if (!o && !discard.isPending) setDeleting(null); }}
        title={t("hm.lease.deleteTitle")}
        description={t("hm.lease.deleteBody")}
        primaryLabel={discard.isPending ? t("hm.working") : t("hm.lease.deleteYes")}
        primaryTone="sienna"
        primaryDisabled={discard.isPending}
        primaryHaptic="warning"
        onPrimary={(e) => {
          e.preventDefault();
          if (deleting && !discard.isPending) discard.mutate(deleting);
        }}
        secondaryLabel={t("hm.lease.keepDraft")}
      />
      <Sheet open={sheet !== null} onOpenChange={(o) => !o && closeSheet()}>
        <SheetContent side="bottom" className="max-h-[92dvh] overflow-y-auto">
          <SheetHero title={sheet === "edit" ? t("hm.lease.lease") : signing ? t("hm.lease.yourLease") : t("hm.lease.signedLease")} />
          {sheet === "edit" && <LeaseEditor handle={editor} tenancyId={tenancyId} adultsHere={r.adults_here ?? null} draft={isOpenLease(open) && open.status === "draft" ? open : null} prefill={prefill} onClose={() => setSheet(null)} />}
          {signing && changed && (
            <div role="alert" className="space-y-2 rounded-lg bg-muted p-3 text-sm" data-testid="lease-changed">
              <p>{t("hm.lease.changed")}</p>
              {isOpenLease(open) && open.status === "sent" ? (
                <Button type="button" size="sm" onClick={() => setSheet({ sign: open })}>
                  {t("hm.lease.readNew")}
                </Button>
              ) : (
                <Button type="button" size="sm" variant="outline" onClick={() => setSheet(null)}>
                  {t("hm.close")}
                </Button>
              )}
            </div>
          )}
          {signedNow && (
            <div className="space-y-3" data-testid="lease-now-signed">
              <p role="status" className="rounded-lg bg-muted p-3 text-sm">{t("hm.lease.isSigned")}</p>
              <ReadSigned l={signedNow} homeLabel={homeLabel} />
            </div>
          )}
          {mineDone && isOpenLease(open) && (
            <p role="status" className="rounded-lg bg-muted p-3 text-sm">{t("hm.lease.youSigned", { names: stillToSign(open).join(", ") })}</p>
          )}
          {signing && !changed && !signedNow && !mineDone && <LeaseSign key={`${signing.id}:${signing.sent_at}`} tenancyId={tenancyId} lease={signing} onClose={() => setSheet(null)} />}
          {sheet !== null && typeof sheet === "object" && "read" in sheet && <ReadSigned l={sheet.read} homeLabel={homeLabel} />}
        </SheetContent>
      </Sheet>
    </section>
  );
}
