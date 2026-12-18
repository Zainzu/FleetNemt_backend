/** Where a login/refresh came from, stored on the session. */
export interface RequestMeta {
  ipAddress?: string;
  userAgent?: string;
}
