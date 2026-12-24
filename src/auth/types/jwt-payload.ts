export interface JwtPayload {
  sub: string; // user id
  sid?: string; // session id; a token without one is refused
  imp?: string; // impersonation id: the token only works while the session is in that mode
}
