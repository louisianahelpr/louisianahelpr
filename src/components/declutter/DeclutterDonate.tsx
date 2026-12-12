/**
 * Declutter: donate what doesn't sell (Q2428, owner 2026-10-27; migration 20261027222743), on the "Haul it away"
 * card. The seller picks a partner charity near the items (admins curate them); "Post a donation job" opens Post a
 * Job pre-filled to drop them there. When that job is completed, each item has a receipt: the item, the date, the
 * charity. No value is ever stated.
 */
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { HeartHandshake } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { chooseDonation, donatePostJobPath, fetchDonationPartnersNear, fetchMyDonations } from "@/lib/declutter/donate";
import { haulAwayErrorMessage } from "@/lib/declutter/haulAwayErrors";
import { haulAwayPostJobPath } from "@/lib/declutter/haulAwayLink";
import { ErrorState } from "@/components/ui/ErrorState";
import { RadioCardList } from "@/components/ui/RadioCardList";
import { getLang, t } from "@/lib/i18n/language";
import { shareFileNative } from "@/lib/nativeShare";
import { report } from "@/lib/errorLogger";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import "@/lib/i18n/enDeclSellTabs";

/** "Helpr's choice": no charity named, so the Helpr takes it to a donation center or the dump (no receipt). */
const HELPR_CHOICE = "helpr";

/**
 * Where the items on the card go (DEC-390, fix queue 12-03): one choice, the Helpr's pick or a partner charity near the
 * items. A charity hands the card its donation job link (`onPostPath`), so the card shows ONE button: the donation job
 * when a charity is picked, the plain haul-away job otherwise. Nothing when no charity is near. `onHasPartners` tells the
 * card whether the choice shows, so the card drops its fixed "Where it goes" line and this list is the only answer.
 */
export function DonatePicker({
  itemIds,
  onPostPath,
  onHasPartners,
  onSaving,
}: {
  itemIds: string[];
  onPostPath?: (path: string | null) => void;
  onHasPartners?: (has: boolean) => void;
  /** FTUD-103: true while a pick saves, so the card holds its post button until it has. */
  onSaving?: (saving: boolean) => void;
}) {
  const qc = useQueryClient();
  const ids = itemIds.join(",");
  const key = ["declutter", "donation-partners", ids];
  const partners = useQuery({ queryKey: key, queryFn: () => fetchDonationPartnersNear(itemIds), enabled: itemIds.length > 0 });
  const choose = useMutation({
    mutationFn: (id: string | null) => chooseDonation(itemIds, id),
    onSuccess: (_done, id) => {
      // DEC-406: say it saved, and what to do next.
      const name = id ? partners.data?.find((p) => p.id === id)?.name : null;
      toast(name ? t("dsl.don.savedCharity", { name }) : t("dsl.don.savedHelpr"));
      void qc.invalidateQueries({ queryKey: key });
    },
    onError: (err) => toast.error(haulAwayErrorMessage(err)),
  });
  const rows = partners.isError ? [] : partners.data ?? [];
  const chosen = rows.find((p) => p.chosen);
  const chosenId = chosen?.id ?? null;
  // FTUD-103: the pick shows at once (optimistic), and the card's button follows it, not the slower server answer; a
  // fast tap used to post a plain haul-away with no receipt. A failed save falls back to what the server holds.
  const shownId = choose.isPending ? choose.variables ?? null : chosenId;
  useEffect(() => {
    onPostPath?.(shownId ? donatePostJobPath(haulAwayPostJobPath(ids.split(","))) : null);
  }, [shownId, ids, onPostPath]);
  const saving = choose.isPending;
  useEffect(() => {
    onSaving?.(saving);
  }, [saving, onSaving]);
  const hasPartners = rows.length > 0;
  useEffect(() => {
    onHasPartners?.(hasPartners);
  }, [hasPartners, onHasPartners]);
  // DEC-401: a failed read says so, with a retry, instead of hiding the choice. DEC-406: a box holds the choice's place
  // while it loads, so the card doesn't jump when the charities arrive.
  if (partners.isError) return <ErrorState variant="inline" title={t("dsl.don.pickerError")} body={haulAwayErrorMessage(partners.error)} onRetry={() => void partners.refetch()} />;
  if (partners.isLoading) return <Skeleton className="h-[116px] w-full rounded-2xl" aria-hidden data-donate-picker-loading="" />;
  // FTUD-26: no partner near these items says so, so the seller knows why there is no charity to pick.
  if (!hasPartners) return <p className="text-ds-13 text-muted-foreground" data-donate-none-near="">{t("dsl.don.noneNear")}</p>;
  return (
    <div className="min-w-0 space-y-2" data-donate-picker="">
      <p className="text-ds-15 font-semibold">{t("dsl.don.choose")}</p>
      {/* The shared choice cards (deep audit #53: the bare radios read as bullets). A pick saves at once; a second
          tap while it saves is ignored. */}
      <RadioCardList
        label={t("dsl.don.choose")}
        value={shownId ?? HELPR_CHOICE}
        onChange={(id) => {
          const next = id === HELPR_CHOICE ? null : id;
          if (!choose.isPending && next !== chosenId) choose.mutate(next);
        }}
        options={[
          { value: HELPR_CHOICE, label: t("dsl.don.helpr"), sub: t("dsl.don.helprSub") },
          ...rows.map((p) => ({
            value: p.id,
            label: <span className="[overflow-wrap:anywhere]">{p.name}</span>,
            sub: (
              <>
                <span className="block [overflow-wrap:anywhere]">
                  {t(p.miles === 1 ? "dsl.don.aboutMile" : "dsl.don.aboutMiles", { address: p.address, n: p.miles })}
                </span>
                {p.takes && <span className="block whitespace-pre-line [overflow-wrap:anywhere]">{t("dsl.don.takes", { what: p.takes })}</span>}
                <span className="block">{t("dsl.don.receipt")}</span>
              </>
            ),
          })),
        ]}
      />
    </div>
  );
}

/** The seller's donation receipts. Nothing until there is one. */
export function DonationReceipts() {
  // FTUD-349: the donor's name goes on the PDF.
  const { profile } = useCurrentUser();
  const mine = useQuery({ queryKey: ["declutter", "my-donations"], queryFn: () => fetchMyDonations() });
  const [saving, setSaving] = useState(false);
  // An error with a retry (audit 2026-10-28: "Pull to refresh" with no button, and a desktop page cannot be pulled).
  if (mine.isError) return <ErrorState variant="inline" title={t("dsl.don.loadError")} body={haulAwayErrorMessage(mine.error)} onRetry={() => void mine.refetch()} />;
  const receipts = (mine.data ?? []).filter((d) => d.receipt && d.donated_at);
  // FTUD-349: one receipt saves as "Save receipt", several as "Save receipts".
  const saveLabel = receipts.length === 1 ? t("dsl.don.save") : t("dsl.don.saveMany");
  // DEC-523 (fix queue 12-03): window.print() did nothing in the iPhone app and printed the whole Selling tab on the
  // web. A one-page PDF of just these receipts goes to the share sheet in the app, or downloads on the web.
  async function save() {
    if (saving) return;
    setSaving(true);
    try {
      // Q178 (12-03 train): the PDF code (jsPDF and the letterhead, ~25 KB gz) loads on this press, never with Selling.
      const { buildDonationReceiptsPdf } = await import("@/lib/declutter/donationReceiptsDocument");
      const file = await buildDonationReceiptsPdf(receipts, new Date(), profile?.full_name);
      const outcome = await shareFileNative({ ...file, title: t("dsl.don.receipts"), dialogTitle: saveLabel, source: "declutterDonationReceipts", suppressDownloadConfirmation: true });
      if (outcome === "downloaded") toast(receipts.length === 1 ? t("dsl.don.saved") : t("dsl.don.savedMany"), { description: file.fileName });
    } catch (err) {
      report(err, { severity: "error", tags: { source: "declutterDonationReceipts.buildPdf" } });
      toast.error(t("dsl.don.saveFailed"));
    } finally {
      setSaving(false);
    }
  }
  if (receipts.length === 0) return null;
  return (
    <section aria-labelledby="donation-receipts-title" className="space-y-2 rounded-2xl border border-border bg-card p-4" data-donation-receipts="">
      <div className="flex items-center gap-2">
        <HeartHandshake className="h-5 w-5 shrink-0" aria-hidden />
        <h2 id="donation-receipts-title" className="text-base font-semibold">{t("dsl.don.receipts")}</h2>
      </div>
      <ul className="divide-y divide-border">
        {receipts.map((d) => (
          <li key={d.item_id} className="py-2 min-w-0">
            <p className="text-ds-14 font-semibold [overflow-wrap:anywhere]">{d.item_title}</p>
            <p className="text-ds-13 text-muted-foreground [overflow-wrap:anywhere]">
              {/* Area 06b L12 (design audit 11-18): the app's one date style, "Nov 17, 2026", in the member's language. */}
              {t("dsl.don.tookIt", { name: d.partner_name, address: d.partner_address, date: new Date(d.donated_at!).toLocaleDateString(getLang() === "es" ? "es-US" : "en-US", { month: "short", day: "numeric", year: "numeric" }) })}
            </p>
          </li>
        ))}
      </ul>
      <p className="text-ds-13 text-muted-foreground">{t("dsl.don.record")}</p>
      {/* L12: the receipt can be kept, as a PDF of just these receipts (DEC-523). */}
      <Button type="button" variant="outline" size="sm" disabled={saving} onClick={() => void save()} data-donation-save="">{saveLabel}</Button>
    </section>
  );
}
