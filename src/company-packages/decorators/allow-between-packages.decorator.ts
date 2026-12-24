import { SetMetadata } from '@nestjs/common';

export const ALLOW_BETWEEN_PACKAGES_KEY = 'allowBetweenPackages';

/**
 * Lets a company whose package expired or was cancelled call a route behind ActivePackageGuard. For
 * what it needs before buying the next one: deactivating the drivers that don't fit.
 */
export const AllowBetweenPackages = () =>
  SetMetadata(ALLOW_BETWEEN_PACKAGES_KEY, true);
