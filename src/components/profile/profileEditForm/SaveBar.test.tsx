import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

import { SaveBar } from "./SaveBar";

/**
 * VN-40 (owner, 2026-09-14): with nothing changed the bar showed a dead
 * "Up to Date" button and a Cancel with nothing to cancel. It now renders only
 * while dirty, saving, or showing the brief "Saved" confirmation.
 *
 * Three properties, and the third was missing until 2026-09-21: the bar's
 * VISIBILITY, the in-flight latch in BOTH directions (engaged while saving and
 * during the Saved confirmation, RELEASED once merely dirty), and the fact that
 * the two buttons are WIRED. Without the last one, `onClick` could be deleted
 * off either button and every assertion here stayed green — a Save changes
 * button that is present, enabled, correctly labelled and does nothing.
 */
const noop = vi.fn();

describe("SaveBar", () => {
  it("renders nothing when there is nothing to save", () => {
    const { container } = render(
      <SaveBar dirty={false} saving={false} justSaved={false} onDiscard={noop} onSave={noop} />,
    );
    expect(container.firstChild).toBeNull();
    expect(screen.queryByText(/Up to Date/i)).toBeNull();
    expect(screen.queryByRole("button", { name: "Discard" })).toBeNull();
  });

  it("offers an enabled Save changes once something changed", () => {
    render(<SaveBar dirty saving={false} justSaved={false} onDiscard={noop} onSave={noop} />);
    expect(screen.getByRole("button", { name: "Save changes" })).toBeEnabled();
  });

  it("stays up while saving and for the Saved confirmation", () => {
    const { rerender } = render(<SaveBar dirty={false} saving justSaved={false} onDiscard={noop} onSave={noop} />);
    expect(screen.getByRole("button", { name: /Saving/ })).toBeDisabled();
    rerender(<SaveBar dirty={false} saving={false} justSaved onDiscard={noop} onSave={noop} />);
    expect(screen.getByRole("button", { name: /Saved/ })).toBeDisabled();
  });

  it("both buttons are wired — Save changes saves, Discard undoes the edits", () => {
    const onSave = vi.fn();
    const onBack = vi.fn();
    render(<SaveBar dirty saving={false} justSaved={false} onDiscard={onBack} onSave={onSave} />);
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(onSave, "Save changes did not call onSave").toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    expect(onBack, "Discard did not call onDiscard").toHaveBeenCalledTimes(1);
  });

  it("the latch really is released — a dirty Save is clickable, a saving one is not", () => {
    const onSave = vi.fn();
    const { rerender } = render(
      <SaveBar dirty saving justSaved={false} onDiscard={noop} onSave={onSave} />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Saving/ }));
    expect(onSave, "a save in flight fired a second save").not.toHaveBeenCalled();
    rerender(<SaveBar dirty saving={false} justSaved={false} onDiscard={noop} onSave={onSave} />);
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(onSave, "the in-flight latch was never released").toHaveBeenCalledTimes(1);
  });
});

// VN-40 itself, plus the wiring of each button.
// @mutate src/components/profile/profileEditForm/SaveBar.tsx | if (!shown) return null;
// @mutate src/components/profile/profileEditForm/SaveBar.tsx | onClick={(e) => onSave(e as unknown as React.FormEvent)}
// @mutate src/components/profile/profileEditForm/SaveBar.tsx | onClick={onDiscard}
