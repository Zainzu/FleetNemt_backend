import { Controller, Get, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import type { AuthUser } from '../auth/types/auth-user';
import { ResponseMessage } from '../common/decorators/response-message.decorator';
import { UserRole } from '../generated/prisma/client';
import { ShiftsService } from './shifts.service';

/** The driver's work timer. */
@ApiTags('Driver app - Time clock')
@ApiBearerAuth()
@Roles(UserRole.DRIVER)
@Controller('driver/shift')
export class ShiftsController {
  constructor(private readonly shifts: ShiftsService) {}

  /** The running shift, and the inspection that allows starting one. Either may be null. */
  @Get()
  current(@CurrentUser() user: AuthUser) {
    return this.shifts.current(user.id);
  }

  @Post('start')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Clocked in')
  start(@CurrentUser() user: AuthUser) {
    return this.shifts.start(user);
  }

  @Post('end')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Clocked out')
  end(@CurrentUser() user: AuthUser) {
    return this.shifts.end(user.id);
  }
}
