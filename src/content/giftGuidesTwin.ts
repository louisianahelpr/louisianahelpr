/** The type of a Spanish twin (giftGuidesEs*.ts): the same keys as the English words, each optional (a gap reads English). */
export type Twin<T> = T extends string ? string : T extends (...a: infer A) => infer R ? (...a: A) => (R extends string ? string : R) : T extends readonly unknown[] ? T : T extends object ? { [K in keyof T]?: Twin<T[K]> } : T;
