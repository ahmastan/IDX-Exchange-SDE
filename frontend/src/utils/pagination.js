export const ELLIPSIS = "…";

// With this many pages or fewer, every page number gets shown
const MAX_WITHOUT_ELLIPSIS = 7;

function range(start, end) {
  return Array.from({ length: end - start + 1 }, (_, i) => start + i);
}

// The items to show in the pagination bar: page numbers and ELLIPSIS markers,
// e.g. page 5 of 24 gives [1, "…", 4, 5, 6, "…", 24].
//
// Each case below lists its own pages, so the first and last page are each
// added exactly once. Long lists always come to 7 items, so the bar keeps its
// width from page to page, and an ellipsis always hides at least two pages
// (hiding just one would take up the same space as showing it).
export function getPageNumbers(currentPage, totalPages) {
  if (totalPages <= MAX_WITHOUT_ELLIPSIS) return range(1, totalPages);

  // Near the start: pages 1-5 are shown in full. The cutoff is 4, not 5,
  // because the middle layout below needs currentPage - 1 to be at least 4;
  // any lower and its first ellipsis would hide only page 2 or nothing.
  if (currentPage <= 4) return [...range(1, 5), ELLIPSIS, totalPages];

  // Near the end: the mirror image, showing the last five pages in full
  if (currentPage >= totalPages - 3) return [1, ELLIPSIS, ...range(totalPages - 4, totalPages)];

  // In the middle: first, last, and the current page with one neighbour on
  // each side
  return [1, ELLIPSIS, currentPage - 1, currentPage, currentPage + 1, ELLIPSIS, totalPages];
}
