import { Request } from 'express';
import { RequestMeta } from '../types/request-meta';

export const requestMeta = (req: Request): RequestMeta => ({
  ipAddress: req.ip,
  userAgent: req.get('user-agent')?.slice(0, 255),
});
