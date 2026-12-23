import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import type { AuthUser } from '../auth/types/auth-user';
import { UserRole } from '../generated/prisma/client';
import { ActivityService } from './activity.service';
import { ListActivityQueryDto } from './dto/list-activity-query.dto';

/** Read only: entries are written by the actions themselves. */
@ApiTags('Activity')
@ApiBearerAuth()
@Roles(UserRole.SUPER_ADMIN, UserRole.COMPANY_ADMIN)
@Controller('activity')
export class ActivityController {
  constructor(private readonly activity: ActivityService) {}

  /** Super admins see everything, company admins their own company. */
  @Get()
  findAll(@CurrentUser() user: AuthUser, @Query() query: ListActivityQueryDto) {
    return this.activity.findAll(user, query);
  }
}
