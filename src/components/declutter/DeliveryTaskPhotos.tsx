import { useQuery } from "@tanstack/react-query";
import { taskPhotoUrl, type TaskView } from "@/lib/helprTasks/api";
import { Button } from "@/components/ui/button";
import { t, useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclDeliver";

// The pickup and drop-off photos on a Helpr delivery, moved out of DeclutterDeliveryViews.tsx unchanged (Q2615).

/** A private task photo through a short-lived signed URL. */
function TaskPhoto({ path, label }: { path: string; label: string }) {
  const url = useQuery({ queryKey: ["helpr-tasks", "photo", path], queryFn: () => taskPhotoUrl(path), staleTime: 5 * 60_000 });
  if (url.isError) {
    return (
      <p className="text-ds-11" role="alert">
        {t("ddw.photo.loadErr", { label })}{" "}
        <Button type="button" variant="link" size="sm" className="h-auto p-0 align-baseline underline" onClick={() => void url.refetch()}>{t("ddw.tryAgain")}</Button>
      </p>
    );
  }
  if (!url.data) return null;
  return (
    <figure className="space-y-1">
      <img loading="lazy" src={url.data} alt={label} className="h-32 w-32 rounded-lg bg-photo-empty object-cover" />
      <figcaption className="text-ds-11 text-muted-foreground">{label}</figcaption>
    </figure>
  );
}

export function TaskPhotos({ view }: { view: TaskView }) {
  useLanguage();
  if (!view.pickup_photo_path && !view.dropoff_photo_path) return null;
  return (
    <div className="flex flex-wrap gap-3">
      {view.pickup_photo_path && <TaskPhoto path={view.pickup_photo_path} label={t("ddw.photo.pickup")} />}
      {view.dropoff_photo_path && <TaskPhoto path={view.dropoff_photo_path} label={t("ddw.photo.dropoff")} />}
    </div>
  );
}
