import { useEffect, useState } from "react";
import { AudioLines, FileText } from "lucide-react";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enMessages";
import { isAudioMime, isImageMime } from "@/lib/messageAttachments";
import { unsentFile, type UnsentFile } from "@/pages/messages/messagesData/unsent";

/** MNO-23: the photo, PDF or voice note of a message that is still on this phone (going up, or "Not sent"). */
export function UnsentAttachment({ userId, clientId, mime, duration }: { userId: string; clientId: string; mime: string; duration?: number | null }) {
  const [file, setFile] = useState<UnsentFile | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let here = true;
    void unsentFile(userId, clientId).then((f) => { if (here) setFile(f); });
    return () => { here = false; };
  }, [userId, clientId]);
  const image = isImageMime(mime);
  useEffect(() => {
    if (!file || !image) return;
    const made = URL.createObjectURL(file.blob);
    setUrl(made);
    return () => { URL.revokeObjectURL(made); setUrl(null); };
  }, [file, image]);
  if (image) {
    return url?.startsWith("blob:")
      ? <img src={url} alt={t("msg.photo")} className="h-40 w-40 rounded-ds-sm object-cover" />
      : <div className="h-40 w-40 rounded-ds-sm bg-photo-empty" aria-hidden />;
  }
  const Icon = isAudioMime(mime) ? AudioLines : FileText;
  return (
    <p className="flex items-center gap-2">
      <Icon className="h-4 w-4 shrink-0" aria-hidden />
      <span className="truncate">{isAudioMime(mime) ? t("msg.voiceNoteLen", { n: duration ?? 0 }) : file?.name ?? "PDF"}</span>
    </p>
  );
}
