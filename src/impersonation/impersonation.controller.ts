import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseFilters,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { ReqMeta } from '../auth/decorators/req-meta.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import type { AuthUser } from '../auth/types/auth-user';
import type { RequestMeta } from '../auth/types/request-meta';
import { ResponseMessage } from '../common/decorators/response-message.decorator';
import { PaginationQueryDto } from '../common/dto/pagination-query.dto';
import { UserRole } from '../generated/prisma/client';
import { AllowWhileImpersonating } from './decorators/allow-while-impersonating.decorator';
import { StartImpersonationDto } from './dto/start-impersonation.dto';
import { FailedStartFilter } from './filters/failed-start.filter';
import { ImpersonationAuditService } from './impersonation-audit.service';
import { ImpersonationService } from './impersonation.service';

@ApiTags('Impersonation')
@ApiBearerAuth()
@Roles(UserRole.SUPER_ADMIN)
@Controller('impersonation')
export class ImpersonationController {
  constructor(
    private readonly impersonation: ImpersonationService,
    private readonly audit: ImpersonationAuditService,
  ) {}

  /**
   * Switches this login to one company. The access token in use stops working: the client refreshes
   * it, and the new one only works for this impersonation.
   */
  @UseFilters(FailedStartFilter)
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post()
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Impersonation started')
  start(
    @CurrentUser() user: AuthUser,
    @Body() dto: StartImpersonationDto,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.impersonation.start(user, dto, meta);
  }

  /** Role COMPANY_ADMIN: what an impersonating super admin is. The service refuses real ones. */
  @Roles(UserRole.COMPANY_ADMIN)
  @AllowWhileImpersonating({ evenEnded: true })
  @Post('exit')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Impersonation ended')
  async exit(@CurrentUser() user: AuthUser) {
    await this.impersonation.exit(user);
  }

  @Get()
  findAll(@Query() query: PaginationQueryDto) {
    return this.audit.findAll(query);
  }

  @Get('failed-starts')
  findFailedStarts(@Query() query: PaginationQueryDto) {
    return this.audit.findFailedStarts(query);
  }

  @Get(':id/events')
  findEvents(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: PaginationQueryDto,
  ) {
    return this.audit.findEvents(id, query);
  }
}
