import { X, Video } from "lucide-react";
import { Label } from "@/components/ui/label";
import { HiddenFileInput } from "@/components/ui/HiddenFileInput";

import "@/lib/i18n/enPostJob";
import { useLanguage } from "@/lib/i18n/language";

interface VideoScopeProps {
  scopeVideoUrl?: string | null;
  onVideoSelect: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onClearVideo?: () => void;
}

// Video scope — optional 30s clip showing the space or work area.
// Gives Helprs better context before they apply.
export function VideoScope({
  scopeVideoUrl,
  onVideoSelect,
  onClearVideo,
}: VideoScopeProps) {
  const { t } = useLanguage();
  return (
    <div className="mt-4">
      <Label className="mb-2 block">
        {t("postJob.video.label")}{" "}
        <span className="font-normal text-muted-foreground">{t("postJob.video.opt")}</span>
      </Label>
      <p className="text-ds-11 font-sans leading-snug mb-2" style={{ color: "hsl(var(--olivewood) / 0.85)" }}>
        {t("postJob.video.why")}
      </p>
      {scopeVideoUrl ? (
        <div className="relative rounded-ds-md overflow-hidden aspect-video bg-black">
          <video src={scopeVideoUrl} controls playsInline className="w-full h-full object-cover" />
          {onClearVideo && (
            <button
              type="button"
              onClick={onClearVideo}
              aria-label={t("postJob.video.remove")}
              className="absolute top-1 right-1 w-9 h-9 rounded-full flex items-center justify-center"
              style={{ background: "rgba(0,0,0,0.5)" }}
            >
              <X className="w-3.5 h-3.5 text-white" />
            </button>
          )}
        </div>
      ) : (
        <label
          className="block w-full rounded-ds-md p-4 text-center cursor-pointer transition-colors focus-within:ring-2 focus-within:ring-[hsl(var(--bark)/0.45)]"
          style={{ border: "1.5px dashed hsl(var(--bark) / 0.3)", background: "hsl(var(--bark) / 0.03)" }}
        >
          <Video className="w-6 h-6 mx-auto mb-1" style={{ color: "hsl(var(--bark) / 0.5)" }} />
          <span className="font-sans text-ds-12" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
            {t("postJob.video.upload")}
          </span>
          <HiddenFileInput accept="video/*" onChange={onVideoSelect} />
        </label>
      )}
    </div>
  );
}
