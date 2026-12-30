/**
 * Signed leases: reading one, its PDF, and the past leases a tenancy no longer shows (moved out of
 * LeasePanel.tsx as is, to keep that file under the component size limit; LeasePanel re-exports
 * SignedLeases and downloadLease).
 */
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetFooter, SheetHero, SheetPrimaryAction } from "@/components/ui/sheet";
import { centralDay, dayLabel } from "@/lib/rentals/rent";
import { report } from "@/lib/errorLogger";
import { shareFileNative } from "@/lib/nativeShare";
import type { LeaseSection } from "@/lib/rentals/leaseTemplate";
import { fetchMyLeases, leaseSignedAt, tenantSignatures, verifiedLeaseSections, type SignedLease } from "@/lib/rentals/lease";
import { buildLeasePdf, leaseSignedAtLabel } from "@/lib/rentals/leasePdf";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enHomes";
import { RENTALS_ITEM_CARD, RentalsCard } from "./rentalsUi";

export const MY_LEASES_KEY = ["rent-my-leases"];

/** The day in Louisiana (HOM-39): a lease signed at 7:30 PM on Dec 27 is Dec 27, though it is already the 28th in UTC. */
export function dayOf(iso: string | null): string {
  return iso ? dayLabel(centralDay(iso)) : "";
}

export function LeaseText({ sections }: { sections: LeaseSection[] }) {
  return (
    // The lease is English in every language: the words both people sign.
    <div className="space-y-4 text-sm leading-relaxed" lang="en" data-testid="lease-text">
      {sections.map((s) => (
        <section key={s.heading} className="space-y-1.5">
          <h3 className="font-semibold">{s.heading}</h3>
          {s.paragraphs.map((p, i) => (
            <p key={i} className={p.startsWith("- ") || /^\([a-j]\) /.test(p) ? "pl-3" : ""}>
              {p}
            </p>
          ))}
        </section>
      ))}
    </div>
  );
}

/** Lead review #5: the PDF prints only after its fingerprint is re-checked against the stored blanks. */
export async function downloadLease(l: SignedLease, homeLabel: string): Promise<void> {
  const v = await verifiedLeaseSections(l);
  if (!v.ok) {
    if (v.reason === "unknown_version") {
      toast.error(t("hm.lease.newerAppRetry"));
      return;
    }
    report(new Error("lease fingerprint mismatch"), { severity: "error", tags: { source: "rentalsLease.pdfHash" }, context: { lease_id: l.id } });
    toast.error(t("hm.lease.noPdf"));
    return;
  }
  try {
    const file = await buildLeasePdf({
      sections: v.sections,
      bodySha256: l.body_sha256,
      landlordSignedName: l.landlord_signed_name,
      landlordSignedAt: l.landlord_signed_at,
      tenants: tenantSignatures(l),
      homeLabel,
    });
    const outcome = await shareFileNative({ ...file, title: t("hm.lease.lease"), dialogTitle: t("hm.lease.saveLease"), source: "rentalsLease", suppressDownloadConfirmation: true });
    if (outcome === "downloaded") toast(t("hm.lease.downloaded"), { description: file.fileName });
  } catch (err) {
    report(err, { severity: "error", tags: { source: "rentalsLease.pdf" } });
    toast.error(t("hm.lease.pdfFailed"));
  }
}

export function SignedRow({ l, homeLabel, onRead, label }: { l: SignedLease; homeLabel: string; onRead: () => void; label?: string }) {
  return (
    <div className="flex items-center justify-between gap-2 text-xs" data-testid="lease-signed">
      <span className="min-w-0 text-muted-foreground">{label ?? t(tenantSignatures(l).length > 1 ? "hm.lease.signedByAll" : "hm.lease.signedByBoth", { when: dayOf(leaseSignedAt(l)) })}</span>
      <span className="flex shrink-0 gap-1">
        <Button type="button" size="sm" variant="outline" onClick={onRead}>
          {t("hm.lease.read")}
        </Button>
        <Button type="button" size="sm" variant="outline" onClick={() => void downloadLease(l, homeLabel)}>
          PDF
        </Button>
      </span>
    </div>
  );
}

export function ReadSigned({ l, homeLabel }: { l: SignedLease; homeLabel: string }) {
  // Round 2 #9 / round 3 L5: the same check as the PDF; a record whose words don't match says so and is reported.
  const v = useQuery({ queryKey: ["rent-lease-verified", l.id, l.body_sha256], queryFn: () => verifiedLeaseSections(l) });
  const mismatch = v.data !== undefined && !v.data.ok && v.data.reason === "mismatch";
  useEffect(() => {
    if (mismatch) report(new Error("lease fingerprint mismatch"), { severity: "error", tags: { source: "rentalsLease.readHash" }, context: { lease_id: l.id } });
  }, [mismatch, l.id]);
  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">
        {t("hm.lease.signedBy", {
          who: [{ name: l.landlord_signed_name, at: l.landlord_signed_at }, ...tenantSignatures(l)].map((s) => `${s.name} (${leaseSignedAtLabel(s.at)})`).join(", "),
        })}
      </p>
      {v.isPending && <div className="h-40 animate-pulse rounded-lg bg-muted" role="status" aria-label={t("hm.lease.loading")} />}
      {v.isError && <p className="text-sm">{t("hm.lease.openFailed")}</p>}
      {v.data && !v.data.ok && (
        <p role="alert" className="rounded-lg bg-muted p-2 text-xs" data-testid="lease-verify-warning">
          {v.data.reason === "unknown_version" ? t("hm.lease.newerApp") : t("hm.lease.wordsDiffer")}
        </p>
      )}
      {v.data?.ok && (
        <>
          <div className="max-h-[60dvh] overflow-y-auto rounded-lg border border-border p-3">
            <LeaseText sections={v.data.sections} />
          </div>
          <SheetFooter>
            <SheetPrimaryAction type="button" onClick={() => void downloadLease(l, homeLabel)}>
              {t("hm.lease.downloadPdf")}
            </SheetPrimaryAction>
          </SheetFooter>
        </>
      )}
    </div>
  );
}

/**
 * Signed leases whose tenancy is no longer on the Homes screen (ended long ago, or deleted with the
 * property or the other person's account): both people keep them (lead review #2).
 */
export function SignedLeases({ shownTenancyIds, side }: { shownTenancyIds: ReadonlySet<string>; side: "landlord" | "tenant" }) {
  const q = useQuery({ queryKey: MY_LEASES_KEY, queryFn: fetchMyLeases });
  const [reading, setReading] = useState<SignedLease | null>(null);
  const rows = (q.data ?? []).filter((l) => l.side === side && (!l.tenancy_id || !shownTenancyIds.has(l.tenancy_id)));
  if (rows.length === 0) return null;
  return (
    <RentalsCard title={t("hm.lease.past")} bare>
      <div className={`${RENTALS_ITEM_CARD} space-y-2`}>
      {rows.map((l) => (
        <SignedRow
          key={l.id}
          l={l}
          homeLabel={l.home_label ?? "home"}
          label={t("hm.lease.pastRow", { home: l.home_label ?? t("hm.aHome"), when: dayOf(leaseSignedAt(l)) })}
          onRead={() => setReading(l)}
        />
      ))}
      </div>
      <Sheet open={reading !== null} onOpenChange={(o) => !o && setReading(null)}>
        <SheetContent side="bottom" className="max-h-[92dvh] overflow-y-auto">
          <SheetHero title={t("hm.lease.signedLease")} />
          {reading && <ReadSigned l={reading} homeLabel={reading.home_label ?? "home"} />}
        </SheetContent>
      </Sheet>
    </RentalsCard>
  );
}
