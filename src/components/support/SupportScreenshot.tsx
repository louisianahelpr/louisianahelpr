// The optional screenshot on a "Something's not working" ticket (FTU-1539). It lived only on the You tab's form; the
// one support form (SupportForm.tsx) offers it to any signed-in sender, on /support and on the tab.
import { useEffect, useRef, useState } from "react";
import { ImagePlus, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { SUPPORT_LABEL_CLASS } from "@/pages/info/support/SupportFormParts";
import { supabase } from "@/integrations/supabase/client";
import { wordInLang } from "@/lib/i18n/inLang";
import { IMMUTABLE_OBJECT_CACHE_CONTROL } from "@/lib/storageCacheControl";
import { storageExtFor } from "@/lib/storageExt";
import { supportScreenshotPath } from "@/lib/supportScreenshot";
import { SUPPORT_SCREENSHOT_TYPES, isAllowedUploadType, unsupportedUploadCopy } from "@/lib/uploadTypes";

/** The picked file, its preview, and its upload. `active` false (another topic, or a guest) drops the picked file. */
export function useSupportScreenshot(userId: string | undefined, active: boolean) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  const clear = () => {
    setFile(null);
    setPreview(null);
  };

  useEffect(() => {
    if (!active) clear();
  }, [active]);
  // The browser keeps an object URL alive until it is revoked: on replace, on remove and on leaving the form.
  useEffect(() => () => {
    if (preview) URL.revokeObjectURL(preview);
  }, [preview]);

  const pick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const next = e.target.files?.[0];
    e.target.value = ""; // allow re-picking the same file
    if (!next) return;
    if (!isAllowedUploadType(next, SUPPORT_SCREENSHOT_TYPES)) {
      toast.error(wordInLang("acct.help.shotType", unsupportedUploadCopy(next, "a JPG, PNG, WebP or HEIC image"), { name: next.name }));
      return;
    }
    if (next.size > 5 * 1024 * 1024) {
      toast.error(wordInLang("acct.help.shotTooBig", "Screenshot must be under 5 MB."));
      return;
    }
    setFile(next);
    setPreview(URL.createObjectURL(next));
  };

  /** Uploads the picked file and returns its storage path; null when there is none or it could not be uploaded. */
  const save = async (): Promise<string | null> => {
    if (!userId || !active || !file) return null;
    setUploading(true);
    try {
      // The extension comes from the file's MIME type, never its name: `file.name.split(".").pop()` is client-chosen
      // text an attacker could use to inject an arbitrary extension (docs/OPEN.md LIVE DEFECT #5).
      const path = supportScreenshotPath(userId, storageExtFor(file, "png"));
      const { error } = await supabase.storage
        .from("user-documents")
        .upload(path, file, { upsert: false, contentType: file.type, cacheControl: IMMUTABLE_OBJECT_CACHE_CONTROL });
      if (error) throw error;
      // The ticket carries the storage PATH, never a signed URL: a token pasted into reports.description 400s after
      // its exp. AdminSupport signs the path when an admin presses "View screenshot".
      return path;
    } catch {
      toast.error(wordInLang("acct.help.shotFailed", "Couldn’t upload the screenshot. We’re sending your message without it."));
      return null;
    } finally {
      setUploading(false);
    }
  };

  return { preview, uploading, pick, clear, save };
}

export function SupportScreenshotField({ shot }: { shot: ReturnType<typeof useSupportScreenshot> }) {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <div className="space-y-1.5" data-support-screenshot="">
      <Label className={SUPPORT_LABEL_CLASS}>
        {wordInLang("acct.help.screenshot", "Screenshot")}{" "}
        <span className="font-normal text-muted-foreground">{wordInLang("acct.help.optional", "(optional)")}</span>
      </Label>
      <input ref={inputRef} type="file" accept="image/*" className="hidden" onChange={shot.pick} />
      {shot.preview && shot.preview.startsWith("blob:") ? (
        <div className="relative inline-block rounded-ds-md overflow-hidden border border-border">
          <img
            loading="lazy"
            decoding="async"
            src={shot.preview}
            alt={wordInLang("acct.help.shotPreview", "Screenshot preview")}
            className="max-h-24 w-auto object-cover"
          />
          <button
            type="button"
            onClick={shot.clear}
            aria-label={wordInLang("acct.help.removeShot", "Remove screenshot")}
            className="absolute top-0 right-0 h-10 w-10 flex items-center justify-center active:scale-[0.95] transition-transform"
          >
            <span className="h-7 w-7 rounded-full bg-background/90 backdrop-blur flex items-center justify-center text-foreground shadow">
              <X className="w-3.5 h-3.5" />
            </span>
          </button>
        </div>
      ) : (
        <Button type="button" variant="outline" size="sm" onClick={() => inputRef.current?.click()} className="w-full justify-center">
          <ImagePlus className="w-4 h-4 mr-2" />
          {wordInLang("acct.help.upload", "Upload screenshot")}
        </Button>
      )}
    </div>
  );
}
