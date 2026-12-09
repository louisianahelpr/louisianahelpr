import { fireEvent, screen, within } from "@testing-library/react";

/**
 * FTU-0839 / V-230 (fix queue 12-03 Q3-07): with no AI answer, the category and condition are two of the owner's six
 * and are asked until the seller picks. Tests that post a hand-filled listing answer both rows first.
 */
export function pickCategoryAndCondition() {
  fireEvent.click(screen.getByRole("button", { name: "Add condition" }));
  fireEvent.click(within(document.querySelector('[data-summary-row="condition"]') as HTMLElement).getByRole("radio", { name: /Used, some wear/ }));
  fireEvent.click(screen.getByRole("button", { name: "Add category" }));
  fireEvent.change(screen.getByLabelText("Search categories"), { target: { value: "other" } });
  fireEvent.click(document.querySelector('[data-summary-row="category"] [data-category-leaf="other"]') as HTMLElement);
}
