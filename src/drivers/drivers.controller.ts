import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import type { AuthUser } from '../auth/types/auth-user';
import { ResponseMessage } from '../common/decorators/response-message.decorator';
import { AllowBetweenPackages } from '../company-packages/decorators/allow-between-packages.decorator';
import { ActivePackageGuard } from '../company-packages/guards/active-package.guard';
import { UserRole } from '../generated/prisma/client';
import { AllowWhileImpersonating } from '../impersonation/decorators/allow-while-impersonating.decorator';
import { DriversService } from './drivers.service';
import { CreateDriverDto } from './dto/create-driver.dto';
import { ListDriversQueryDto } from './dto/list-drivers-query.dto';
import { UpdateDriverStatusDto } from './dto/update-driver-status.dto';
import { UpdateDriverDto } from './dto/update-driver.dto';

/**
 * A company admin manages their own company's drivers. companyId always comes from
 * the logged-in user (COMPANY_ADMIN always has one: DB CHECK), never from the request.
 */
@ApiTags('Drivers')
@ApiBearerAuth()
@Roles(UserRole.COMPANY_ADMIN)
@UseGuards(ActivePackageGuard)
@Controller('drivers')
export class DriversController {
  constructor(private readonly drivers: DriversService) {}

  @AllowWhileImpersonating()
  @Post()
  @ResponseMessage('Driver created')
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateDriverDto) {
    return this.drivers.create(user.companyId!, dto, user.id);
  }

  @AllowBetweenPackages()
  @Get()
  findAll(@CurrentUser() user: AuthUser, @Query() query: ListDriversQueryDto) {
    return this.drivers.findAll(user.companyId!, query);
  }

  @Get(':id')
  findOne(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.drivers.findOne(user.companyId!, id);
  }

  @AllowWhileImpersonating()
  @Patch(':id')
  @ResponseMessage('Driver updated')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateDriverDto,
  ) {
    return this.drivers.update(user.companyId!, id, dto, user.id);
  }

  /** Without a running package this only deactivates: activating needs a seat, see the service. */
  @AllowBetweenPackages()
  @Patch(':id/status')
  @ResponseMessage('Driver status updated')
  updateStatus(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateDriverStatusDto,
  ) {
    return this.drivers.updateStatus(user.companyId!, id, dto.status, user.id);
  }
}
