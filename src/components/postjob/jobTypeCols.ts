/**
 * The Job type picker's column class for 1, 2 or 3 choices (Post a job, LogisticsSection).
 * Tailwind needs the whole class name as a literal to emit it, so these are
 * spelled out rather than built as `grid-cols-${n}`.
 */
export const jobTypeCols = (n: number) => (n === 3 ? "grid-cols-3" : n === 2 ? "grid-cols-2" : "grid-cols-1");
