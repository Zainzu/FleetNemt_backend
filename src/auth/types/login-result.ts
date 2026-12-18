import { UserProfile } from '../selects/profile.select';
import { IssuedTokens } from './issued-tokens';

export interface LoginResult {
  tokens: IssuedTokens;
  user: UserProfile;
}
