import { PaginationMeta } from './paginated.result';

/**
 * Optional: return this when you want to set the message inline.
 * Most handlers just return plain data.
 */
export class SuccessResponse<T = null> {
  // Fields are declared and assigned in this order so the JSON reads
  // { success, message, data, meta }.
  readonly success = true as const;
  readonly message?: string;
  readonly data: T;
  readonly meta?: PaginationMeta;

  constructor(data: T = null as T, message?: string, meta?: PaginationMeta) {
    this.message = message;
    this.data = data;
    this.meta = meta;
  }
}
