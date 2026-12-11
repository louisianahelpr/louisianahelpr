/**
 * Loaded on demand by ListForSellerPanel (so the Declutter modules stay out of the Jobs chunk).
 * LEAD-LIST-FOR-SELLER (owner 10-31 ~10:30 PM): on a "Have a Helpr list it" job, the hired Helpr writes the listings
 * here, on the SELLER's account, and sends them for the seller's approval. The Helpr only sees this job's listings,
 * can change one until it is sent, and never puts one on sale: the seller approves each (or all) on Selling. The job
 * counts as done for the Helpr once they are sent (the server's completion_requires_listings_sent until then).
 */
import { useCallback, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SellPhotos, MAX_PHOTOS } from "@/components/declutter/DeclutterSellPhotos";
import { ConfirmSheet } from "@/components/declutter/DeclutterConfirmSheet";
import { Textarea } from "@/components/ui/textarea";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { CATEGORIES } from "@/lib/declutter/categoryIcons";
import { CONDITION_LABEL, SIZE_LABEL } from "@/components/declutter/declutterUi";
import { formatPrice } from "@/lib/declutter/distance";
import { posterFirstName } from "@/lib/deletedPerson";
import { getCity } from "@/lib/locationUtils";
import { requestAiDraftFromPhotos, type DeliverySize } from "@/lib/declutter/api";
import { AiPriceLine, SellAiDraftPanel, useSellAiDraft, withCoverFile, type AiFields } from "@/components/declutter/SellAiDraft";
import {
  fetchHelprJobListings,
  helprCreateListing,
  helprDeleteListing,
  helprSendListings,
  helprUpdateListing,
  helprUploadListingPhoto,
  type HelprJobListing,
  type HelprJobListingRow,
  type HelprTakenOverListing,
} from "@/lib/declutter/listForSeller";
import { NativeSelect } from "@/components/ui/select";
import type { MsgKey } from "@/lib/i18n/en";
import { t } from "@/lib/i18n/language";
import { ErrorState } from "@/components/ui/ErrorState";
import { wordInLang } from "@/lib/i18n/inLang";
import "@/lib/i18n/enListForSeller";

const statusWord = (s: HelprJobListing["status"]) => t(`lfs.st.${s}` as MsgKey);
/** DEC-522 second review: a listing the seller took over to edit herself (20261203175350 sends none of its fields). */
const isTakenOver = (r: HelprJobListingRow): r is HelprTakenOverListing => r.status === "taken_over";

const dollars = (s: string) => Math.round(Number(s.replace(/[^0-9.]/g, "")) * 100);
const cents = (n: number) => (n % 100 === 0 ? String(n / 100) : (n / 100).toFixed(2));
type Err = Error & { userMessage?: string };

/** The Helpr's add form, and the edit form of an unsent draft (`editing`): the area is kept as first written.
 *  FTU-0549: a new listing's area starts as the job's own town (`town`, the job's location), so it isn't asked again;
 *  the Helpr can still change it. */
function ListingForm({ jobId, helprId, seller, town, editing, onDone, onFailed }: {
  jobId: string; helprId: string; seller: string; town?: string | null; editing?: HelprJobListing; onDone: () => void; onFailed: () => void;
}) {
  const [title, setTitle] = useState(editing?.title ?? "");
  const [description, setDescription] = useState(editing?.description ?? "");
  const [category, setCategory] = useState<string>(editing?.category ?? CATEGORIES[0].key);
  const [condition, setCondition] = useState(editing?.condition_stars ?? 4);
  const [size, setSize] = useState<keyof typeof SIZE_LABEL>(
    editing && editing.delivery_size in SIZE_LABEL ? (editing.delivery_size as keyof typeof SIZE_LABEL) : "small");
  const [price, setPrice] = useState(editing ? cents(editing.price_cents) : "");
  const [lowest, setLowest] = useState(editing && editing.floor_price_cents !== editing.price_cents ? cents(editing.floor_price_cents) : "");
  const [area, setArea] = useState(() => (editing ? "" : getCity(town ?? "")));
  const [photos, setPhotos] = useState<File[]>([]);
  // DEC-529: a save that failed part way keeps the listing it made and the photos already up, so Save again finishes
  // that listing (update + the photos not yet attached) and never makes a second draft.
  const createdId = useRef<string | null>(null);
  const uploadedN = useRef(0);
  const [savedPhotos, setSavedPhotos] = useState(0);
  const setPhotoList = (next: File[]) => setPhotos(next.slice(0, MAX_PHOTOS));
  // The same photo draft and price suggestion as Sell one (lead 11-01): the photos on the device are read (never
  // stored by the read), the empty fields are written, and "Write it again" asks once more. Only a NEW listing starts
  // it by itself; an unsent draft being edited asks only when the Helpr taps.
  const aiForm: AiFields = { title, description, category, deliverySize: size as DeliverySize, conditionStars: condition, price };
  const setAiForm = useCallback((update: (f: AiFields) => AiFields) => {
    const next = update({ title, description, category, deliverySize: size as DeliverySize, conditionStars: condition, price });
    setTitle(next.title);
    setDescription(next.description);
    if (CATEGORIES.some((c) => c.key === next.category)) setCategory(next.category);
    if (next.deliverySize in SIZE_LABEL) setSize(next.deliverySize as keyof typeof SIZE_LABEL);
    setCondition(next.conditionStars);
    setPrice(next.price);
  }, [title, description, category, size, condition, price]);
  const aiAsk = useMemo(() => (photos.length > 0 ? withCoverFile(photos, (f) => requestAiDraftFromPhotos(f)) : null), [photos]);
  const ai = useSellAiDraft({ ask: aiAsk, form: aiForm, setForm: setAiForm, autoStart: !editing && photos.length > 0, photosAdded: photos.length });
  const save = useMutation({
    mutationFn: async () => {
      const priceCents = dollars(price);
      const fields = {
        title: title.trim(), description: description.trim(), category, conditionStars: condition, deliverySize: size,
        priceCents, floorPriceCents: lowest ? dollars(lowest) : priceCents,
      };
      let id: string;
      if (editing) {
        id = editing.item_id;
        await helprUpdateListing(id, fields);
      } else if (createdId.current) {
        id = createdId.current;
        await helprUpdateListing(createdId.current, fields);
      } else {
        id = await helprCreateListing(jobId, fields, area.trim());
        createdId.current = id;
      }
      uploadedN.current = 0;
      for (const f of photos) {
        await helprUploadListingPhoto(helprId, id, f);
        uploadedN.current += 1;
      }
      return id;
    },
    onSuccess: () => { toast(editing ? t("lfs.updated") : t("lfs.saved")); onDone(); },
    // DEC-529 / FTU-0549: a failure is an error toast, and the list re-reads so a half-made draft shows with its photos.
    onError: (e: Err) => {
      // The photos that went up are on the listing now: they leave the tiles, so Save again sends only the rest.
      const done = uploadedN.current;
      uploadedN.current = 0;
      if (done > 0) { setPhotos((p) => p.slice(done)); setSavedPhotos((n) => n + done); }
      toast.error(e.userMessage ?? t("lfs.saveFail"));
      onFailed();
    },
  });
  const hasPhoto = photos.length > 0 || savedPhotos > 0 || (editing?.photo_count ?? 0) > 0;
  const needArea = !editing && !createdId.current;
  // FTU-0549: Save said nothing about why it was grey; the first thing still missing shows under it.
  const missing = !hasPhoto ? "lfs.miss.photo" : title.trim().length < 3 ? "lfs.miss.title" : dollars(price) < 100 ? "lfs.miss.price"
    : needArea && area.trim().length < 2 ? "lfs.miss.area" : null;
  const ready = missing === null;
  return (
    <form
      className="space-y-3 rounded-2xl border border-border p-3"
      aria-label={editing ? t("lfs.editAria", { title: editing.title }) : t("lfs.newAria", { name: seller })}
      onSubmit={(e) => { e.preventDefault(); if (ready && !save.isPending) save.mutate(); }}
    >
      {/* DEC-548 / FTU-0549: the Sell screen's own photo tiles (previews, remove, drag to reorder), not a bare file box. */}
      <p className="text-ds-13 font-medium">{editing ? t("lfs.addPhotos", { count: editing.photo_count }) : t("lfs.photos")}</p>
      <SellPhotos uploaded={[]} held={photos} uploading={save.isPending ? photos.length : 0}
        onFiles={(files) => setPhotoList([...photos, ...Array.from(files ?? [])])}
        onRemoveUploaded={() => {}} onRemoveHeld={(i) => setPhotoList(photos.filter((_, j) => j !== i))}
        onReorderHeld={(from, to) => { const next = [...photos]; next.splice(to, 0, ...next.splice(from, 1)); setPhotoList(next); }}
        tipDone aiPanel={photos.length > 0 ? <SellAiDraftPanel state={ai.state} onRun={ai.run} oneScreen /> : null} />
      <label className="block text-ds-13 font-medium">{t("lfs.title")}
        <Input className="mt-1" value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <label className="block text-ds-13 font-medium">{t("lfs.description")}
        <Textarea className="mt-1" value={description} maxLength={2000} onChange={(e) => setDescription(e.target.value)} />
      </label>
      <label className="block text-ds-13 font-medium">{t("lfs.category")}
        <NativeSelect wrapperClassName="mt-1" value={category} onChange={(e) => setCategory(e.target.value)}>
          {CATEGORIES.map((c) => <option key={c.key} value={c.key}>{wordInLang(`decl.cat.${c.key}`, c.label)}</option>)}
        </NativeSelect>
      </label>
      <label className="block text-ds-13 font-medium">{t("lfs.condition")}
        <NativeSelect wrapperClassName="mt-1" value={condition} onChange={(e) => setCondition(Number(e.target.value))}>
          {[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{wordInLang(`decl.cond.${n}`, CONDITION_LABEL[n])}</option>)}
        </NativeSelect>
      </label>
      {ai.state.status === "done" && <AiPriceLine draft={ai.state.draft} />}
      <label className="block text-ds-13 font-medium">{t("lfs.price")}
        <Input className="mt-1" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
      </label>
      {/* DEC-548: the owner's posting fields show; Size (the photo draft fills it) and Lowest price (the price when
          left blank) wait under More details. */}
      <details className="rounded-xl border border-border px-3 py-2" data-lfs-more="">
        <summary className="min-h-11 cursor-pointer py-2 text-ds-13 font-semibold">{t("lfs.moreDetails")}</summary>
        <div className="space-y-3 pb-1">
          <label className="block text-ds-13 font-medium">{t("lfs.size")}
            <NativeSelect wrapperClassName="mt-1" value={size} onChange={(e) => setSize(e.target.value as keyof typeof SIZE_LABEL)}>
              {(Object.keys(SIZE_LABEL) as (keyof typeof SIZE_LABEL)[]).map((k) => <option key={k} value={k}>{wordInLang(`decl.size.${k}`, SIZE_LABEL[k])}</option>)}
            </NativeSelect>
          </label>
          <label className="block text-ds-13 font-medium">{t("lfs.lowest")}
            <Input className="mt-1" inputMode="decimal" value={lowest} placeholder={t("lfs.samePrice")} onChange={(e) => setLowest(e.target.value)} />
          </label>
        </div>
      </details>
      {needArea && (
        <label className="block text-ds-13 font-medium">{t("lfs.area")}
          <Input className="mt-1" value={area} maxLength={80} onChange={(e) => setArea(e.target.value)} />
        </label>
      )}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" className="rounded-full" onClick={onDone}>{t("lfs.cancel")}</Button>
        <Button type="submit" className="rounded-full" disabled={!ready || save.isPending}>{editing ? t("lfs.saveChanges") : t("lfs.saveListing")}</Button>
      </div>
      {missing && <p className="text-right text-ds-13 text-muted-foreground" data-lfs-missing="">{t(missing)}</p>}
    </form>
  );
}

export type PanelProps = {
  jobId: string;
  job: { category?: string | null; helper_completed_at?: string | null; location?: string | null };
  posterName?: string | null;
};

export default function ListForSellerPanelOpen({ jobId, job, posterName }: PanelProps) {
  const { user } = useCurrentUser();
  const qc = useQueryClient();
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  // FTU-0549 / DEC-548: Delete asks first; a deleted draft and its photos can't come back.
  const [asking, setAsking] = useState<HelprJobListing | null>(null);
  const key = ["declutter", "helpr-job-listings", jobId];
  const { data: rows = [], isError: listFailed, isSuccess: listLoaded, refetch: refetchRows } = useQuery({ queryKey: key, queryFn: () => fetchHelprJobListings(jobId) });
  const refresh = () => void qc.invalidateQueries({ queryKey: key });
  const send = useMutation({
    mutationFn: () => helprSendListings(jobId),
    onSuccess: (n) => { toast(n === 1 ? t("lfs.sentOne") : t("lfs.sentMany", { count: n })); refresh(); },
    onError: (e: Err) => toast.error(e.userMessage ?? t("lfs.sendFail")),
  });
  const remove = useMutation({
    mutationFn: (id: string) => helprDeleteListing(user?.id ?? "", id),
    onSuccess: refresh,
    onSettled: () => setAsking(null),
    onError: (e: Err) => toast.error(e.userMessage ?? t("lfs.deleteFail")),
  });
  if (!user) return null;
  const seller = posterFirstName(posterName) || t("lfs.theSeller");
  // DEC-522 second review: a listing the seller took over is hers; the Helpr sees only that she has it.
  const own = rows.filter((r): r is HelprJobListing => !isTakenOver(r));
  const drafts = own.filter((r) => r.status === "draft").length;
  const editing = own.find((r) => r.item_id === editingId && r.status === "draft");
  const close = () => { setAdding(false); setEditingId(null); refresh(); };

  return (
    <section aria-label={t("lfs.aria", { name: seller })} data-list-for-seller="" className="space-y-3 text-left">
      <p className="text-ds-13 text-muted-foreground">
        {t("lfs.intro", { name: seller })}
      </p>
      {/* The two actions come first, above the list, so on a phone they are on screen without scrolling past every
          listing (b55's 375 check: below the fold, under the bottom bar). */}
      {/* DEC-528: a failed read used to look like an empty list, so the Helpr added the same listings again. */}
      {listFailed && <ErrorState variant="inline" title={t("lfs.loadFailed", { name: seller })} onRetry={() => void refetchRows()} />}
      {adding || editing
        ? <ListingForm key={editing?.item_id ?? "new"} jobId={jobId} helprId={user.id} seller={seller} town={job.location} editing={editing} onDone={close} onFailed={refresh} />
        : (
          <div className="space-y-2" data-list-for-seller-actions="">
            {drafts > 0 && (
              <Button className="w-full rounded-full" disabled={send.isPending} onClick={() => send.mutate()}>
                {drafts === 1 ? t("lfs.sendOne", { name: seller }) : t("lfs.sendAll", { count: drafts, name: seller })}
              </Button>
            )}
            <Button variant="outline" className="w-full rounded-full" disabled={!listLoaded} onClick={() => setAdding(true)}>{t("lfs.add", { name: seller })}</Button>
          </div>
        )}
      {rows.length > 0 && (
        <ul className="divide-y divide-border rounded-2xl border border-border">
          {rows.map((r) => isTakenOver(r) ? (
            <li key={r.item_id} className="py-2 pl-3 pr-1" data-list-for-seller-taken-over={r.item_id}>
              <p className="truncate text-ds-15 font-medium">{t("lfs.takenOverTitle")}</p>
              <p className="text-ds-13 text-muted-foreground">{t("lfs.st.taken_over", { name: seller })}</p>
            </li>
          ) : (
            <li key={r.item_id} className="flex items-center gap-0.5 py-2 pl-3 pr-1">
              <div className="min-w-0 flex-1">
                <p className="truncate text-ds-15 font-medium">{r.title}</p>
                <p className="text-ds-13 text-muted-foreground">{formatPrice(r.price_cents)} · {statusWord(r.status)}</p>
              </div>
              {r.status === "draft" && (
                <>
                  <Button variant="ghost" className="px-2" aria-label={t("lfs.editAria", { title: r.title })} disabled={adding || !!editing}
                    onClick={() => setEditingId(r.item_id)}>{t("lfs.edit")}</Button>
                  {/* DEC-529: no Delete while a form is open (as Edit): a failed Save keeps its half-made draft in this
                      list, and deleting it there would leave Save again updating a listing that is gone. */}
                  <Button variant="ghost" className="px-2" aria-label={t("lfs.deleteAria", { title: r.title })} disabled={remove.isPending || adding || !!editing}
                    onClick={() => setAsking(r)}>{t("lfs.delete")}</Button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      <ConfirmSheet open={!!asking} title={t("lfs.deleteQ")} confirmLabel={t("lfs.delete")} pending={remove.isPending} destructive
        testId="lfs-delete" onConfirm={() => asking && remove.mutate(asking.item_id)} onClose={() => setAsking(null)}>
        {t("lfs.deleteBody")}
      </ConfirmSheet>
    </section>
  );
}
