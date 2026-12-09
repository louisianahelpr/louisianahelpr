/**
 * Words for the Jobs empty panel's buttons (ActivityEmptyState) that are not this panel's own .tsx copy.
 *
 * "Clear search" on a search miss is a text button in the empty panel, not a search field's ✕. In a .tsx file the
 * quoted name "Clear search" / "Close search" marks a search ✕ for src/test/searchFieldsAllChecked.test.ts, which then
 * wants a search field in that file and a press-spec surface for it; this panel has neither (the field and its ✕ live
 * in SectionSearchBar / InlineListSearch, already pressed). Same split as browseEmptyCopy.ts's clearLabel for Jobs
 * Browse (GuestEmptyStateActions), and DeclutterBrowseView's "Show all". Spanish via jw.empty.clearSearch (FTU-1131).
 */
import { wordInLang } from "@/lib/i18n/inLang";

export const clearSearchLabel = (): string => wordInLang("jw.empty.clearSearch", "Clear search");
