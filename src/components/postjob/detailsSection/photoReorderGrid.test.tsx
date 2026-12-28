/**
 * SPQ-01 (audit 2026-12-28): dragging photos on Post a job. Live, 8 of 12 drags ended where they began and photo 3 never
 * became the cover, because each photo's position was its key: the order was handed back changed on every step.
 *
 * @mutate src/components/postjob/detailsSection/PhotoReorderGrid.tsx | key={imagePreviews.indexOf(src) === i ? src : `${src}#${i}`} | key={i}
 * @mutate src/components/postjob/detailsSection/PhotoReorderGrid.tsx |               {...reorder.handlers(i)} |
 * @mutate src/components/postjob/detailsSection/PhotoReorderGrid.tsx | onClick={() => { madeCover.current = true; move(i, 0); }} | onClick={() => undefined}
 * @mutate src/components/postjob/detailsSection/PhotoReorderGrid.tsx | madeCover.current = true; move(i, 0); | move(i, 0);
 * @mutate src/pages/post-job/useJobMediaUpload.ts | setImagePreviews((prev) => nextOrder.map((i) => prev[i])); | setImagePreviews(reordered.map((f) => URL.createObjectURL(f)));
 */
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import PhotoReorderGrid from "./PhotoReorderGrid";
import { useJobMediaUpload } from "@/pages/post-job/useJobMediaUpload";

const RGB = ["blob:red", "blob:green", "blob:blue", "blob:four", "blob:five"];
const asked = vi.fn();
/** `fresh`: every photo gets a new address on each move, as the form did before 2026-12-28. */
function Form({ n = 3, fresh = false }: { n?: number; fresh?: boolean }) {
  const [photos, setPhotos] = useState(RGB.slice(0, n));
  return (
    <PhotoReorderGrid imagePreviews={photos} imageFiles={[]} onImageSelect={() => undefined} onRemoveImage={() => undefined}
      onReorderImages={(next) => { asked(next); setPhotos((p) => next.map((i) => (fresh ? `${p[i]}+` : p[i]))); }} />
  );
}
const tiles = () => [...document.querySelectorAll<HTMLElement>("[data-held-index]")];
const order = () => tiles().map((t) => t.querySelector("img")?.getAttribute("src")?.replace("blob:", ""));
const overTile = (i: number) => { document.elementFromPoint = () => tiles()[i]; };
function drag(from: number, through: number[]) {
  const tile = tiles()[from];
  const at = { button: 0, pointerType: "mouse", pointerId: 1 };
  fireEvent.pointerDown(tile, { ...at, clientX: from * 90, clientY: 10 });
  for (const i of through) {
    overTile(i);
    fireEvent.pointerMove(tile, { ...at, clientX: i * 90 + 30, clientY: 10 });
  }
  fireEvent.pointerUp(tile, { ...at, clientX: through[through.length - 1] * 90 + 30, clientY: 10 });
}
afterEach(() => { cleanup(); asked.mockReset(); });

describe("the photos on Post a job", () => {
  it("the last photo dragged to the front is the cover, and the order changes once, on release", () => {
    render(<Form />);
    drag(2, [1, 0]);
    expect(order()).toEqual(["blue", "red", "green"]);
    expect(asked).toHaveBeenCalledTimes(1);
    expect(tiles()[0].querySelector("[data-photo-cover]")).not.toBeNull();
  });

  it("a photo on the second row can be moved up too", () => {
    render(<Form n={5} />);
    drag(4, [1]);
    expect(order()).toEqual(["red", "five", "green", "blue", "four"]);
  });

  it("a moved photo keeps its own tile (its address is its key)", () => {
    render(<Form />);
    const blue = tiles()[2];
    drag(2, [0]);
    expect(tiles()[0]).toBe(blue);
  });

  it("Make cover does it without a drag, and every button says which photo", () => {
    render(<Form />);
    fireEvent.click(screen.getByRole("button", { name: "Make photo 3 the cover" }));
    expect(order()).toEqual(["blue", "red", "green"]);
    expect(screen.queryByRole("button", { name: "Make photo 1 the cover" })).toBeNull();
    for (const n of [1, 2, 3]) expect(screen.getByRole("button", { name: `Remove photo ${n}` })).toBeTruthy();
  });

  it("Make cover by keyboard keeps focus on the photo that is the cover now, even if every address changes", () => {
    for (const fresh of [false, true]) {
      render(<Form fresh={fresh} />);
      const button = screen.getByRole("button", { name: "Make photo 3 the cover" });
      button.focus();
      fireEvent.click(button);
      expect(document.activeElement).toBe(tiles()[0].querySelector("[data-photo-cover]"));
      expect(order()[0]).toContain("blue");
      cleanup();
    }
  });

  it("the form reorders the addresses it has, and makes no new ones", () => {
    let made = 0;
    const create = vi.spyOn(URL, "createObjectURL").mockImplementation(() => `blob:${++made}`);
    const { result } = renderHook(() => useJobMediaUpload());
    act(() => result.current.addPrefillImages(["a", "b", "c"].map((n) => new File([n], `${n}.jpg`, { type: "image/jpeg" }))));
    act(() => result.current.reorderImages([2, 0, 1]));
    expect(result.current.imagePreviews).toEqual(["blob:3", "blob:1", "blob:2"]);
    expect(result.current.imageFiles.map((f) => f.name)).toEqual(["c.jpg", "a.jpg", "b.jpg"]);
    create.mockRestore();
  });
});
