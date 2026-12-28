import { useLayoutEffect, useRef } from "react";
import type { TextareaHTMLAttributes } from "react";
import { Textarea } from "@/components/ui/textarea";
import { useIsWebDesktop } from "@/hooks/useIsWebDesktop";
import { cn } from "@/lib/utils";

/** The tallest the composer grows (max-h-32) before it scrolls inside itself. */
const MAX_HEIGHT_PX = 128;

type ComposerFieldProps = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "onKeyDown" | "rows" | "enterKeyHint"> & {
  value: string;
  /** Desktop web: Enter sends (Shift+Enter is a new line). A phone's return key always adds a line; Send sends. */
  onSendKey: () => void;
};

/**
 * FTU-0459 (audit 12-03): the chat composer was a one-line <input> for messages up to 4,000 characters, so at 375 a
 * long job detail scrolled sideways out of view and a line break was impossible. It is now the order chat's growing
 * textarea: one line to start, up to max-h-32, then it scrolls inside itself.
 */
export function ComposerField({ value, onSendKey, className, ...rest }: ComposerFieldProps) {
  const desktop = useIsWebDesktop();
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, MAX_HEIGHT_PX)}px`;
  }, [value]);
  return (
    <Textarea
      ref={ref}
      rows={1}
      value={value}
      enterKeyHint={desktop ? "send" : "enter"}
      onKeyDown={(e) => {
        if (!desktop || e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
        e.preventDefault();
        onSendKey();
      }}
      // MNO-26: on a 320px phone the usual side padding left room for "Messag"; the hint fits with less.
      className={cn("min-h-11 max-h-32 resize-none py-2.5 leading-normal max-[359px]:px-2.5", className)}
      {...rest}
    />
  );
}
