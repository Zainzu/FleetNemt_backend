export interface JwtPayload {
  sub: string; // user id
  sid?: string; // session id; missing only in tokens issued before it was added
}
