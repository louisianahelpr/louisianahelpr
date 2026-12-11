/**
 * Keeps a NEW one-item listing on the device from the first photo (audit posting 1030 #1: a leave or reload threw away
 * the photos, the written listing and every edit, with no warning). Sell a bunch's saving (useDeviceSaved) with one
 * item's record. The tax tick is not kept: it is a statement the seller makes when posting.
 *
 * A listing Post already made a draft for keeps that draft's id, so coming back never makes a second one; a draft that
 * has since gone live or gone away is not reopened.
 */
import { useCallback, useMemo, useRef, useState } from "react";
import { fetchItem, type PickupWindow, type SellerHandover } from "@/lib/declutter/api";
import type { BunchPhoto } from "@/lib/declutter/bunch";
import { SELL_ONE_KEY, deviceStore, type SavedPhotos } from "@/lib/declutter/bunchSaved";
import type { AiMemory } from "./SellAiDraft";
import type { FormState } from "./sellForm";
import { useDeviceSaved } from "./useDeviceSaved";
import { wordInLang } from "@/lib/i18n/inLang";

export interface SellOneWork {
  form: FormState;
  coords: { lat: number; lng: number; address: string } | null;
  ways: SellerHandover[];
  windows: PickupWindow[];
  keepUpWanted: boolean;
  autoFreeWanted: number | null;
  createdId: string | null;
  /** What the AI wrote and what the seller changed, so Write it again still keeps their edits after a reload. */
  aiMemory: AiMemory | null;
  /** The size came from the AI or the seller, so it isn't asked for again. */
  sizeKnown: boolean;
  /** FTU-1769: the seller picked the size themselves (absent on work kept before), so "our guess" stays on the AI's. */
  sizePicked?: boolean;
  /** FTU-0839: the category and condition came from the AI or the seller (absent on work kept before). */
  categoryKnown?: boolean;
  conditionKnown?: boolean;
  /** DEC-305: the id the early photo copies went up under (absent on work kept before). */
  newItemId?: string | null;
  /** DEC-305: each kept photo's early copy already in storage, by photo key, so a reopened screen attaches it, never sends it again. */
  staged?: Record<string, string>;
}
/** What a kept listing brings back: the work, its photos, and each photo's early copy (DEC-305). */
export type BroughtBack = SellOneWork & { held: File[]; stagedFiles?: ReadonlyMap<File, string> };
type SavedSellOne = SavedPhotos & SellOneWork;

const store = deviceStore<SavedSellOne>(SELL_ONE_KEY);
const NONE_STAGED: ReadonlyMap<File, string> = new Map();
const NOT_SAVED = "We couldn't save your listing on this device, so keep this page open until you've posted it.";

/** `userId` undefined: nothing is kept (a saved draft, or a listing answering a Wanted post). */
export function useSellSaved(
  userId: string | undefined,
  work: SellOneWork,
  held: File[],
  /** Returns `"hold"` to keep saving off until `release()` (the seller is still choosing what to open). */
  onRestore: (back: BroughtBack) => void | "hold",
  /** DEC-305: each held photo's early copy once it is up (useSellFlowState's stage), kept with the work. */
  stagedPaths: ReadonlyMap<File, string> = NONE_STAGED,
) {
  const keys = useRef(new WeakMap<File, string>());
  const nextKey = useRef(0);
  const keyOf = useCallback((f: File) => {
    let k = keys.current.get(f);
    if (!k) {
      k = `p${Date.now()}-${(nextKey.current += 1)}`;
      keys.current.set(f, k);
    }
    return k;
  }, []);
  const photos = useMemo<BunchPhoto[]>(() => held.map((file) => ({ key: keyOf(file), file })), [held, keyOf]);
  const [restored, setRestored] = useState(false);
  const finished = useRef(false);
  const { form, coords, ways, windows, keepUpWanted, autoFreeWanted, createdId } = work;
  const staged = useMemo(() => {
    const out: Record<string, string> = {};
    for (const p of photos) {
      const path = stagedPaths.get(p.file);
      if (path) out[p.key] = path;
    }
    return out;
  }, [photos, stagedPaths]);
  const hasWork = photos.length > 0 || !!createdId || !!form.title.trim() || !!form.description.trim() || !!form.price.trim();
  const { note, flush, clearSaved, release, nothingKept } = useDeviceSaved<SellOneWork & { photos: BunchPhoto[] }, SavedSellOne>({
    store,
    userId,
    snapshot: { ...work, staged, photos },
    watch: [form, coords, ways, windows, keepUpWanted, autoFreeWanted, createdId, work.sizeKnown, work.sizePicked, work.categoryKnown, work.conditionKnown, photos, work.newItemId, staged],
    plan: ({ photos: keep, ...rest }) => {
      const empty = keep.length === 0 && !rest.createdId && !rest.form.title.trim() && !rest.form.description.trim() && !rest.form.price.trim();
      return finished.current || empty ? null : { photos: keep, meta: rest };
    },
    restore: async ({ saved, photos: back }, stale) => {
      let draftId = saved.createdId;
      if (draftId) {
        try {
          const row = await fetchItem(draftId);
          if (row && row.status !== "draft") {
            // It went live (or was sold or taken down) after this was saved: there is nothing left to bring back.
            await store.clearNow();
            return;
          }
          if (!row) draftId = null;
        } catch (err) {
          // A failed read is not "gone": keep the id, so the next Post updates that draft, or says why it can't.
          console.warn("[declutter] could not check the saved listing's draft", err);
        }
      }
      if (stale()) return;
      back.forEach((p) => keys.current.set(p.file, p.key));
      setRestored(true);
      return onRestore({
        form: saved.form,
        coords: saved.coords,
        ways: saved.ways,
        windows: saved.windows,
        keepUpWanted: saved.keepUpWanted,
        autoFreeWanted: saved.autoFreeWanted,
        createdId: draftId,
        aiMemory: saved.aiMemory,
        sizeKnown: saved.sizeKnown,
        sizePicked: saved.sizePicked,
        categoryKnown: saved.categoryKnown,
        conditionKnown: saved.conditionKnown,
        newItemId: saved.newItemId ?? null,
        held: back.map((p) => p.file),
        stagedFiles: new Map(back.flatMap((p): [File, string][] => (saved.staged?.[p.key] ? [[p.file, saved.staged[p.key]]] : []))),
      });
    },
    warn: hasWork && !finished.current,
    notSaved: wordInLang("dsv.notSaved", NOT_SAVED),
  });

  /** Posted, or the seller started over: nothing is left to bring back. */
  const finish = useCallback(() => {
    finished.current = true;
    return clearSaved();
  }, [clearSaved]);

  // `saveNow`: a guest's "Create your free account" waits for the listing to be on the device before leaving (guestSellDraft.ts).
  // `nothingKept`: the device was read for this member and held no listing (FTU-0141's "not in this browser" line).
  return { note, restored, nothingKept, dismissRestored: () => setRestored(false), finish, saveNow: flush, release };
}
