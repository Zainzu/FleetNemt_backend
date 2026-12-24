import { SetMetadata } from '@nestjs/common';

export const ALLOW_WHILE_IMPERSONATING_KEY = 'allowWhileImpersonating';

export interface AllowWhileImpersonatingOptions {
  /** Also after the impersonation has ended: only for exiting it. */
  evenEnded?: boolean;
}

/**
 * Lets an impersonating super admin call a route that changes something. Without it ImpersonationGuard
 * refuses everything but reading, so new routes start out blocked. Don't use it for anything
 * destructive, financial, or about accounts and passwords.
 */
export const AllowWhileImpersonating = (
  options: AllowWhileImpersonatingOptions = {},
) => SetMetadata(ALLOW_WHILE_IMPERSONATING_KEY, options);
