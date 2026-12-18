import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { CookieOptions, Request, Response } from 'express';
import { AppConfiguration } from '../config/configuration.interface';
import { REFRESH_COOKIE } from './auth.constants';

/** Reads, writes and clears the web client's httpOnly refresh-token cookie. */
@Injectable()
export class RefreshCookieService {
  private readonly options: CookieOptions;

  constructor(config: ConfigService<AppConfiguration, true>) {
    this.options = {
      httpOnly: true, // JavaScript can't read it, so XSS can't steal it
      secure: config.get('app.environment', { infer: true }) === 'production',
      sameSite: 'strict', // never sent on cross-site requests (CSRF)
      path: REFRESH_COOKIE.path,
    };
  }

  set(res: Response, token: string, expires: Date): void {
    res.cookie(REFRESH_COOKIE.name, token, { ...this.options, expires });
  }

  clear(res: Response): void {
    res.clearCookie(REFRESH_COOKIE.name, this.options);
  }

  read(req: Request): string | undefined {
    const cookies = req.cookies as Record<string, string | undefined>;
    return cookies[REFRESH_COOKIE.name];
  }
}
