import { useEffect, type RefObject } from "react";

/**
 * scrollToField (postJobFormHelpers) asks a hidden screen to open when the submit pass refuses a field on it.
 * FormStep's listener (moved out for the component size limit).
 */
export function useShowFormPage(rootRef: RefObject<HTMLDivElement | null>, setPage: ((n: number) => void) | undefined): void {
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const onShow = (e: Event) => {
      const n = Number((e.target as HTMLElement).dataset.formPage);
      if (n >= 1 && n <= 4) setPage?.(n);
    };
    root.addEventListener("lh:show-form-page", onShow);
    return () => root.removeEventListener("lh:show-form-page", onShow);
  }, [setPage]);
}
