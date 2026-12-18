export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

/** Return this (via paginate()) to get `meta` in the response. */
export class PaginatedResult<T> {
  constructor(
    readonly items: T[],
    readonly meta: PaginationMeta,
  ) {}
}

export function paginate<T>(
  items: T[],
  total: number,
  { page, limit }: { page: number; limit: number },
): PaginatedResult<T> {
  return new PaginatedResult(items, {
    page,
    limit,
    total,
    totalPages: Math.ceil(total / limit),
  });
}
