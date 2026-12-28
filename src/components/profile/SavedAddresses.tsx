import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ChevronRight, MapPin } from "lucide-react";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHero, DialogPrimaryAction, DialogSecondaryAction } from "@/components/ui/dialog";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { Button } from "@/components/ui/button";
import { ListRow } from "@/components/ui/ListRow";
import { AddressBlock } from "@/components/postjob/AddressBlock";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { report } from "@/lib/errorLogger";
import { readSavedAddresses, removeAddress, saveAddress, savedAddressesKey, SAVED_ADDRESSES_MAX, type SettingsAddress } from "@/lib/savedAddresses";
import { useSavedJobAddress, type SavedAddress } from "@/pages/post-job/useSavedJobAddress";
import { composeLocationString } from "@/pages/post-job/postJobFormHelpers";
import "@/lib/i18n/enAccount";
import { useLanguage } from "@/lib/i18n/language";

/**
 * Settings > Your account > Saved address (design audit area 09 M14, V-324): the address Post a job fills in first. The
 * member adds, edits and removes their own here, up to four; with none kept, the row still shows the last job's address,
 * which Post a job offers the same way.
 */
export function SavedAddressRow() {
  const { t } = useLanguage();
  const { savedAddress } = useSavedJobAddress();
  const fromJob = savedAddress && !savedAddress.fromSettings ? savedAddress : null;
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  return (
    <>
      <ListRow variant="flush" data-settings-row="saved-address" onClick={() => { setMounted(true); setOpen(true); }}
        className="glass-press w-full min-h-[56px] flex items-center gap-3 px-4 py-3 text-left transition-colors">
        <span className="flex-1 min-w-0">
          <span className="block text-ds-15 font-semibold leading-tight text-foreground">{t("acct.savedAddress")}</span>
          <span className="block text-ds-13 text-muted-foreground mt-0.5 break-words">
            {savedAddress ? composeLocationString(savedAddress) : t("acct.savedAddressNone")}
          </span>
          {/* SET-11: with none kept this is the last job's address, which is not on the list the row opens. */}
          {fromJob && <span className="block text-ds-13 text-muted-foreground mt-0.5">{t("acct.addr.fromJob")}</span>}
        </span>
        <ChevronRight className="w-4 h-4 shrink-0 text-muted-foreground" aria-hidden />
      </ListRow>
      {mounted && <SavedAddressesDialog open={open} onOpenChange={setOpen} fromJob={fromJob} />}
    </>
  );
}

const lineOf = (a: SettingsAddress) => composeLocationString({ streetAddress: a.street, city: a.city, addrState: "LA", zipCode: a.zip });
const BLANK = { id: null as string | null, street: "", city: "", state: "LA", zip: "" };

function SavedAddressesDialog({ open, onOpenChange, fromJob }: { open: boolean; onOpenChange: (open: boolean) => void; fromJob: SavedAddress | null }) {
  const { t } = useLanguage();
  const { user } = useCurrentUser();
  const qc = useQueryClient();
  const { data: rows, isError, refetch } = useQuery({
    queryKey: savedAddressesKey(user?.id),
    enabled: open && !!user?.id,
    staleTime: 0,
    queryFn: () => readSavedAddresses(user?.id as string),
  });
  /** The address being typed (id null: a new one), or null while the list shows. */
  const [draft, setDraft] = useState<typeof BLANK | null>(null);
  const [removing, setRemoving] = useState<SettingsAddress | null>(null);
  const [busy, setBusy] = useState(false);

  const set = (part: Partial<typeof BLANK>) => setDraft((d) => (d ? { ...d, ...part } : d));
  const zipShort = !!draft && draft.zip.trim() !== "" && draft.zip.replace(/\D/g, "").length < 5;
  const ready = !!draft && !!draft.street.trim() && !!draft.city.trim() && !!draft.zip.trim() && !zipShort && draft.state === "LA";
  const close = (next: boolean) => {
    if (!next) setDraft(null);
    onOpenChange(next);
  };

  const run = async (work: () => Promise<void>, done: string) => {
    setBusy(true);
    try {
      await work();
      setDraft(null);
      // Settings' list and Post a job's address share the start of this key.
      await qc.invalidateQueries({ queryKey: ["post-job-saved-address"] });
      toast(done);
    } catch (err) {
      toast.error(t("acct.addr.tryAgain"));
      report(err, { tags: { source: "SavedAddresses" } });
    } finally {
      setBusy(false);
    }
  };
  const save = () => {
    if (!draft || !ready || !user) return;
    const { id, street, city, zip } = draft;
    void run(() => saveAddress(user.id, id, { street, city, zip }), t("acct.addr.saved"));
  };
  const remove = () => {
    const row = removing;
    setRemoving(null);
    if (row) void run(() => removeAddress(row.id), t("acct.addr.removed"));
  };

  return (
    <>
      <Dialog open={open && !removing} onOpenChange={close}>
        <DialogContent>
          <DialogHero title={draft ? t(draft.id ? "acct.addr.editTitle" : "acct.addr.addTitle") : t("acct.savedAddress")} />
          <DialogDescription>{t("acct.addr.about")}</DialogDescription>
          <DialogBody>
            {draft ? (
              <AddressBlock
                streetAddress={draft.street}
                setStreetAddress={(street) => set({ street })}
                city={draft.city}
                setCity={(city) => set({ city })}
                addrState={draft.state}
                setAddrState={(state) => set({ state })}
                zipCode={draft.zip}
                setZipCode={(zip) => set({ zip })}
                zipWarning={zipShort ? t("acct.addr.zipShort") : null}
                privacyLine={false}
              />
            ) : isError ? (
              <div role="alert" className="space-y-2">
                <p className="text-ds-14 text-foreground">{t("acct.addr.loadFailed")}</p>
                <Button type="button" variant="outline" size="sm" onClick={() => void refetch()}>{t("acct.cards.retry")}</Button>
              </div>
            ) : !rows ? (
              <div data-addresses-loading="" aria-hidden className="h-14 w-full rounded-ds-sm bg-muted animate-pulse" />
            ) : rows.length === 0 && fromJob ? (
              // SET-11: the address the row shows, with a way to keep it as it is, or correct it, instead of "No saved address yet."
              <div data-address-from-job="">
                <div className="flex items-center gap-3">
                  <MapPin className="w-5 h-5 shrink-0 text-muted-foreground" aria-hidden />
                  <span className="flex-1 min-w-0">
                    <span className="block text-ds-15 font-semibold leading-tight text-foreground break-words">{composeLocationString(fromJob)}</span>
                    <span className="block text-ds-13 text-muted-foreground mt-0.5">{t("acct.addr.fromJob")}</span>
                  </span>
                </div>
                <p className="text-ds-13 text-muted-foreground mt-2">{t("acct.addr.fromJobAbout")}</p>
                <div className="flex flex-wrap gap-2 mt-2">
                  <Button type="button" variant="outline" size="sm" disabled={busy || !user}
                    onClick={() => { if (user) void run(() => saveAddress(user.id, null, { street: fromJob.streetAddress, city: fromJob.city, zip: fromJob.zipCode }), t("acct.addr.saved")); }}>
                    {t("acct.addr.keep")}
                  </Button>
                  <Button type="button" variant="ghost" size="sm" disabled={busy}
                    onClick={() => setDraft({ id: null, street: fromJob.streetAddress, city: fromJob.city, state: "LA", zip: fromJob.zipCode })}>
                    {t("acct.addr.edit")}
                  </Button>
                </div>
              </div>
            ) : rows.length === 0 ? (
              <p className="text-ds-14 text-muted-foreground">{t("acct.addr.none")}</p>
            ) : (
              <ul className="divide-y divide-border">
                {rows.map((a, i) => (
                  <li key={a.id} data-saved-address={a.id} className="py-3 first:pt-0 last:pb-0">
                    <div className="flex items-center gap-3">
                      <MapPin className="w-5 h-5 shrink-0 text-muted-foreground" aria-hidden />
                      <span className="flex-1 min-w-0">
                        <span className="block text-ds-15 font-semibold leading-tight text-foreground break-words">{lineOf(a)}</span>
                        {i === 0 && rows.length > 1 && <span className="block text-ds-13 text-muted-foreground mt-0.5">{t("acct.addr.first")}</span>}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-2 mt-2">
                      <Button type="button" variant="outline" size="sm" disabled={busy} aria-label={t("acct.addr.editA11y", { address: a.street })}
                        onClick={() => setDraft({ id: a.id, street: a.street, city: a.city, state: "LA", zip: a.zip })}>
                        {t("acct.addr.edit")}
                      </Button>
                      <Button type="button" variant="ghost" size="sm" disabled={busy} aria-label={t("acct.addr.removeA11y", { address: a.street })} onClick={() => setRemoving(a)}>
                        {t("acct.addr.remove")}
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </DialogBody>
          <DialogFooter>
            <DialogSecondaryAction onClick={() => (draft ? setDraft(null) : close(false))}>
              {draft ? t("acct.addr.back") : t("acct.cards.close")}
            </DialogSecondaryAction>
            {(draft || (rows && rows.length < SAVED_ADDRESSES_MAX)) && (
              <DialogPrimaryAction
                disabled={busy || (!!draft && !ready)}
                onClick={(e) => { e.preventDefault(); if (draft) save(); else setDraft(BLANK); }}
              >
                {draft ? t("acct.addr.save") : t("acct.addr.add")}
              </DialogPrimaryAction>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <BrandConfirmDialog
        open={!!removing}
        onOpenChange={(next) => { if (!next) setRemoving(null); }}
        title={t("acct.addr.removeTitle")}
        description={removing ? t("acct.addr.removeBody", { address: lineOf(removing) }) : ""}
        primaryLabel={t("acct.addr.remove")}
        primaryTone="sienna"
        onPrimary={remove}
        secondaryLabel={t("acct.cards.keep")}
      />
    </>
  );
}
