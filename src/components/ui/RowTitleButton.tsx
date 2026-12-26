import { forwardRef, type ButtonHTMLAttributes } from "react";

/**
 * A row's title as the row's one control (UI-19, audit 12-25): a real button whose tap area (::after) covers the whole row,
 * so the row can hold other buttons ("Read more", quick actions) beside it. A row that is itself a button cannot: a screen
 * reader does not announce a button inside a button (axe nested-interactive).
 *
 * The row is `relative`; every other control in it is `relative z-[1]`, above the tap area.
 */
export const RowTitleButton = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement>>(
  ({ className = "", type = "button", ...props }, ref) => (
    <button
      ref={ref}
      type={type}
      className={`block w-full text-left [letter-spacing:inherit] outline-none after:absolute after:inset-0 after:content-[''] focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-[hsl(var(--bark))] ${className}`.trim()}
      {...props}
    />
  ),
);
RowTitleButton.displayName = "RowTitleButton";
