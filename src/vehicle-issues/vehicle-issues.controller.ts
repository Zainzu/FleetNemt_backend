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
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import type { AuthUser } from '../auth/types/auth-user';
import { ResponseMessage } from '../common/decorators/response-message.decorator';
import { ActivePackageGuard } from '../company-packages/guards/active-package.guard';
import { UserRole } from '../generated/prisma/client';
import { AllowWhileImpersonating } from '../impersonation/decorators/allow-while-impersonating.decorator';
import { CreateVehicleIssueDto } from './dto/create-vehicle-issue.dto';
import { ListVehicleIssuesQueryDto } from './dto/list-vehicle-issues-query.dto';
import { ResolveVehicleIssueDto } from './dto/resolve-vehicle-issue.dto';
import { VehicleIssuesService } from './vehicle-issues.service';

@ApiTags('Vehicle issues')
@ApiBearerAuth()
@Roles(UserRole.COMPANY_ADMIN)
@UseGuards(ActivePackageGuard)
@Controller('vehicle-issues')
export class VehicleIssuesController {
  constructor(private readonly issues: VehicleIssuesService) {}

  @Get()
  findAll(
    @CurrentUser() user: AuthUser,
    @Query() query: ListVehicleIssuesQueryDto,
  ) {
    return this.issues.findAll(user.companyId!, query);
  }

  @AllowWhileImpersonating()
  @Post()
  @ResponseMessage('Issue added')
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateVehicleIssueDto) {
    return this.issues.create(user.companyId!, dto, user.id);
  }

  @Post(':id/resolve')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Issue resolved')
  resolve(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ResolveVehicleIssueDto,
  ) {
    return this.issues.resolve(user.companyId!, id, dto.resolution, user.id);
  }
}
