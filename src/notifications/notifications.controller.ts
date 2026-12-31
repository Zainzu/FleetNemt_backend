import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import type { AuthUser } from '../auth/types/auth-user';
import { PaginationQueryDto } from '../common/dto/pagination-query.dto';
import { UserRole } from '../generated/prisma/client';
import { PushTokenDto } from './dto/push-token.dto';
import { ReadNotificationsDto } from './dto/read-notifications.dto';
import { NotificationsService } from './notifications.service';

@ApiTags('Notifications')
@ApiBearerAuth()
@Roles(UserRole.COMPANY_ADMIN, UserRole.DRIVER)
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  findAll(@CurrentUser() user: AuthUser, @Query() query: PaginationQueryDto) {
    return this.notifications.findAll(user.id, query);
  }

  @Get('unread-count')
  unread(@CurrentUser() user: AuthUser) {
    return this.notifications.unread(user.id);
  }

  @Post('read')
  @HttpCode(HttpStatus.OK)
  markRead(@CurrentUser() user: AuthUser, @Body() dto: ReadNotificationsDto) {
    return this.notifications.markRead(user.id, dto.id);
  }

  /** Called by the app after logging in and whenever the phone gets a new token. */
  @Put('push-token')
  @Roles(UserRole.DRIVER)
  setPushToken(@CurrentUser() user: AuthUser, @Body() dto: PushTokenDto) {
    return this.notifications.setPushToken(user.sessionId, dto.token);
  }
}
