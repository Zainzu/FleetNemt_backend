import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'isPublic';

/** Skip the global JwtAuthGuard (login, refresh, health checks...). */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
