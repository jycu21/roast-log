export const PAGE_SIZE = 100;

/** Template: {first}–{last} of {total} */
export const pageLine = (page: number, total: number, size = PAGE_SIZE): string =>
  total === 0 ? "0 of 0" : `${page * size + 1}–${Math.min(total, (page + 1) * size)} of ${total}`;

export const pageOf = <T,>(rows: readonly T[], page: number, size = PAGE_SIZE): T[] => rows.slice(page * size, (page + 1) * size);

export const lastPage = (total: number, size = PAGE_SIZE): number => Math.max(0, Math.ceil(total / size) - 1);
