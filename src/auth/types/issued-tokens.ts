import { ClientType } from '../../generated/prisma/client';

export interface IssuedTokens {
  accessToken: string;
  expiresIn: number; // access token lifetime, seconds
  refreshToken: string;
  refreshTokenExpiresAt: Date;
  clientType: ClientType;
}
