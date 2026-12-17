import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { X } from "lucide-react";

/**
 * JOB-489 (audit 12-03): the photos a person picked as dispute evidence, as 56 px thumbnails with an X on each,
 * instead of filename pills ("IMG_4521.HEIC") nobody can tell apart. Shared by the filing and follow-up dialogs.
 */
export function EvidenceThumbs({ files, onRemove }: { files: File[]; onRemove: (i: number) => void }) {
  const [urls, setUrls] = useState<string[]>([]);
  useEffect(() => {
    const made = files.map((f) => (typeof URL.createObjectURL === "function" ? URL.createObjectURL(f) : ""));
    setUrls(made);
    return () => made.forEach((u) => u && URL.revokeObjectURL?.(u));
  }, [files]);
  if (files.length === 0) return null;
  return (
    <ul className="flex flex-wrap gap-2" data-evidence-thumbs="">
      {files.map((f, i) => (
        <li key={`${f.name}-${i}`} className="relative h-14 w-14">
          {urls[i] ? (
            <img src={urls[i]} alt={`Photo ${i + 1}`} className="h-14 w-14 rounded-xl object-cover" />
          ) : (
            <span className="block h-14 w-14 rounded-xl bg-muted" aria-label={`Photo ${i + 1}`} role="img" />
          )}
          <Button
            type="button"
            variant="ghost"
            size="iconCompact"
            aria-label={`Remove photo ${i + 1}`}
            onClick={() => onRemove(i)}
            className="absolute -right-4 -top-4 rounded-full"
          >
            <X className="h-3.5 w-3.5" aria-hidden />
          </Button>
        </li>
      ))}
    </ul>
  );
}

/** "Attach 1 photo" / "Attach 3 photos": the follow-up dialog's commit button, in the app's own words. */
export function attachPhotosLabel(n: number): string {
  return `Attach ${n} photo${n === 1 ? "" : "s"}`;
}
