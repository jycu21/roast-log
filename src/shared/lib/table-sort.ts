export type Sort<C extends string> = { column: C; direction: "asc" | "desc" } | null;
export type SortValue = string | number | null;

/** Each click on a header goes default → ascending → descending → default. */
export const nextSort = <C extends string>(sort: Sort<C>, column: C): Sort<C> => {
  if (sort === null || sort.column !== column) return { column, direction: "asc" };
  return sort.direction === "asc" ? { column, direction: "desc" } : null;
};

/** Sorted by the column; blanks always go last. With no sort, the rows keep their order. */
export const sortRows = <T, C extends string>(rows: readonly T[], sort: Sort<C>, valueOf: (row: T, column: C) => SortValue): T[] => {
  if (sort === null) return [...rows];
  const sign = sort.direction === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const x = valueOf(a, sort.column);
    const y = valueOf(b, sort.column);
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
    return (x < y ? -1 : x > y ? 1 : 0) * sign;
  });
};
