import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { report } from "@/lib/errorLogger";
import { squarePhotoUrl } from "@/lib/declutter/photoSizes";
import { declutterNoticeItemId } from "./notificationPanelHelpers";
import type { Notification } from "./types";

/** The bucket Declutter photos live in (DECLUTTER_PHOTO_BUCKET in src/lib/declutter/api.ts, not imported so the bell
 *  does not carry the Declutter api chunk). */
const PHOTO_BUCKET = "job-photos";
/** 40 CSS px drawn; 96 covers 2.4x. */
const NOTICE_PHOTO_PX = 96;

/**
 * Vinted vs Declutter 12-11 #13: each Declutter notice about one item shows that item's first photo. ONE read for
 * every item in the list, only once the list has notices about items. A failed read is reported and the icons stay.
 */
export function useNotificationItemPhotos(notifications: Notification[]): Map<string, string> {
  const key = [...new Set(notifications.map(declutterNoticeItemId).filter((id): id is string => !!id))].sort().join(",");
  const [photos, setPhotos] = useState<Map<string, string>>(() => new Map());
  useEffect(() => {
    if (!key) return;
    let live = true;
    void (async () => {
      const { data, error } = await supabase
        .from("declutter_item_photos")
        .select("item_id, storage_path, position")
        .in("item_id", key.split(","))
        .order("position", { ascending: true });
      if (!live) return;
      if (error) {
        report(error, { severity: "warning", tags: { source: "NotificationPanel.itemPhotos" } });
        return;
      }
      const next = new Map<string, string>();
      for (const p of data ?? []) {
        if (next.has(p.item_id) || !p.storage_path) continue;
        const original = supabase.storage.from(PHOTO_BUCKET).getPublicUrl(p.storage_path).data.publicUrl;
        next.set(p.item_id, squarePhotoUrl(original, NOTICE_PHOTO_PX) ?? original);
      }
      setPhotos(next);
    })().catch((e: unknown) => report(e, { severity: "warning", tags: { source: "NotificationPanel.itemPhotos" } }));
    return () => {
      live = false;
    };
  }, [key]);
  return photos;
}
