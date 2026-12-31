import { Controller, Get, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import type { AuthUser } from '../auth/types/auth-user';
import { AppConfiguration } from '../config/configuration.interface';
import { UserRole } from '../generated/prisma/client';
import { RealtimeService } from './realtime.service';

/** Proxies close a connection that stays silent. */
const HEARTBEAT_MS = 25_000;

@ApiTags('Live updates')
@ApiBearerAuth()
@Roles(UserRole.COMPANY_ADMIN)
@Controller('events')
export class RealtimeController {
  constructor(
    private readonly realtime: RealtimeService,
    private readonly config: ConfigService<AppConfiguration, true>,
  ) {}

  /**
   * Server-sent events: "changed" whenever something in the company changed. Closed after the life
   * of an access token, so the dashboard comes back with a new one and its login is checked again.
   */
  @Get()
  stream(@CurrentUser() user: AuthUser, @Res() res: Response) {
    res.set({
      'Content-Type': 'text/event-stream',
      'X-Accel-Buffering': 'no', // nginx would hold the events back
    });
    res.flushHeaders();
    res.write(': connected\n\n');

    const changes = this.realtime
      .of(user.companyId!)
      .subscribe(() => res.write('data: changed\n\n'));
    const heartbeat = setInterval(() => res.write(': ping\n\n'), HEARTBEAT_MS);
    const life = setTimeout(
      () => res.end(),
      this.config.get('auth.accessTtlSeconds', { infer: true }) * 1000,
    );
    res.on('close', () => {
      changes.unsubscribe();
      clearInterval(heartbeat);
      clearTimeout(life);
    });
  }
}
