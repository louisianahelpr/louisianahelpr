import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { addShopItemPhoto, removeShopItemPhoto, reorderShopItemPhotos, requestShopItemAiCheck, type ShopItem } from "@/lib/shops/items";
import { shopsErrorMessage } from "@/lib/shops/errors";
import { wordInLang } from "@/lib/i18n/inLang";
import "@/lib/i18n/enShopEdit";

/** The item editor's photo add / reorder / remove, with the live item's re-check (moved out of ShopItemEditor, size ratchet). */
export function useShopItemPhotos({ ownerId, id, status, refresh }: { ownerId: string; id: string | null; status: string; refresh: () => void }) {
  const qc = useQueryClient();
  // SHO-116: the check runs in the background (the grid refreshes as soon as the photo is in; the 5-minute sweep
  // covers a check that never answers). SHO-133: inside the 30-day hold a clean check also sends it for a check, and
  // the owner is told.
  const recheckLive = async () => {
    if (status !== "live" || !id) return;
    try {
      const v = await requestShopItemAiCheck(id);
      if (v.flagged) toast.warning(wordInLang("sed.ie.photoFlagged", "Our checks flagged a photo. The item is off your shop until our team looks at it."));
      await qc.invalidateQueries({ queryKey: ["shops", "items"] });
      const now = qc.getQueriesData<ShopItem[]>({ queryKey: ["shops", "items"] }).flatMap(([, list]) => list ?? []).find((i) => i.id === id);
      if (!v.flagged && now?.status === "pending_review") toast(wordInLang("sed.ie.photoHeld", "It's waiting for a quick check before it shows again."));
    } catch (checkErr) {
      console.warn("[shops] photo check did not run on the live item; it stays live", checkErr);
    }
  };
  // SHO-132: several photos per pick, one after another (each takes the next position, so the order picked is the
  // order shown and the first stays the cover), with "Adding photo 3 of 8" while they go.
  const [photoProgress, setPhotoProgress] = useState<{ done: number; total: number } | null>(null);
  const addPhoto = useMutation({
    mutationFn: async (files: File[]) => {
      try {
        for (let i = 0; i < files.length; i++) {
          setPhotoProgress({ done: i, total: files.length });
          await addShopItemPhoto(ownerId, id as string, files[i]);
        }
      } finally {
        setPhotoProgress(null);
      }
    },
    onSuccess: () => { refresh(); void recheckLive(); },
    // A refusal part way keeps the photos already added: the list refreshes to show them.
    onError: (err) => { refresh(); toast.error(shopsErrorMessage(err)); },
  });
  // SHO-121: the owner puts the photos in order; the same photos, so no new check.
  const reorderPhotos = useMutation({
    mutationFn: (photoIds: string[]) => reorderShopItemPhotos(id as string, photoIds),
    onSuccess: () => refresh(),
    onError: (err) => { refresh(); toast.error(shopsErrorMessage(err)); },
  });
  const removePhoto = useMutation({
    mutationFn: (photoId: string) => removeShopItemPhoto(photoId),
    onSuccess: () => { refresh(); void recheckLive(); },
    onError: (err) => toast.error(shopsErrorMessage(err)),
  });
  return { photoProgress, setPhotoProgress, addPhoto, reorderPhotos, removePhoto };
}
