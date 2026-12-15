import type { CSSProperties } from "react";

/** The F409 reserve: card-height rows for the first cards, half as many rows where they sit two to a row (lg). */
export const paidRowsReserve = (cards: number) => ({ "--paid-rows": cards, "--paid-rows-lg": Math.ceil(cards / 2) }) as CSSProperties;
