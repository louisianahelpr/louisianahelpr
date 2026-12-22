import { useEffect, useState } from "react";
import { safeImageSrc } from "@/components/reviewPanel/types";

/** A held (not yet uploaded) photo's preview; its object URL is let go when it leaves. */
export function ShopHeldPhoto({ file }: { file: File }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    if (typeof URL.createObjectURL !== "function") return;
    const url = URL.createObjectURL(file);
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  // A soft tile while the local preview is made (never an empty box; photoPlaceholderEverywhere). Only a blob:/https:
  // preview reaches the DOM (safeImageSrc, as Review photos do; CodeQL js/xss-through-dom).
  const shown = src ? safeImageSrc(src) : undefined;
  return shown ? <img src={shown} alt="" className="h-full w-full object-cover" /> : <span className="block h-full w-full bg-muted" aria-hidden />;
}
