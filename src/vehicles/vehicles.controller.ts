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
import { PaginationQueryDto } from '../common/dto/pagination-query.dto';
import { ResponseMessage } from '../common/decorators/response-message.decorator';
import { ActivePackageGuard } from '../company-packages/guards/active-package.guard';
import { UserRole } from '../generated/prisma/client';
import { AllowWhileImpersonating } from '../impersonation/decorators/allow-while-impersonating.decorator';
import { AssignDriverDto } from './dto/assign-driver.dto';
import { ListVehiclesQueryDto } from './dto/list-vehicles-query.dto';
import { SaveVehicleDto } from './dto/save-vehicle.dto';
import { UpdateVehicleStatusDto } from './dto/update-vehicle-status.dto';
import { VehiclesService } from './vehicles.service';

/** A company admin manages their own company's vehicles, like DriversController. */
@ApiTags('Vehicles')
@ApiBearerAuth()
@Roles(UserRole.COMPANY_ADMIN)
@UseGuards(ActivePackageGuard)
@Controller('vehicles')
export class VehiclesController {
  constructor(private readonly vehicles: VehiclesService) {}

  @AllowWhileImpersonating()
  @Post()
  @ResponseMessage('Vehicle added')
  create(@CurrentUser() user: AuthUser, @Body() dto: SaveVehicleDto) {
    return this.vehicles.create(user.companyId!, dto, user.id);
  }

  @Get()
  findAll(@CurrentUser() user: AuthUser, @Query() query: ListVehiclesQueryDto) {
    return this.vehicles.findAll(user.companyId!, query);
  }

  /** For the dashboards. Super admins get the totals of all companies. */
  @Get('counts')
  @Roles(UserRole.SUPER_ADMIN, UserRole.COMPANY_ADMIN)
  counts(@CurrentUser() user: AuthUser) {
    return this.vehicles.counts(user);
  }

  @Get(':id')
  findOne(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.vehicles.findOne(user.companyId!, id);
  }

  @Get(':id/drivers')
  history(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: PaginationQueryDto,
  ) {
    return this.vehicles.history(user.companyId!, id, query);
  }

  @AllowWhileImpersonating()
  @Patch(':id')
  @ResponseMessage('Vehicle updated')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SaveVehicleDto,
  ) {
    return this.vehicles.update(user.companyId!, id, dto, user.id);
  }

  @Patch(':id/status')
  @ResponseMessage('Vehicle status updated')
  updateStatus(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateVehicleStatusDto,
  ) {
    return this.vehicles.updateStatus(user.companyId!, id, dto.status, user.id);
  }

  @AllowWhileImpersonating()
  @Patch(':id/driver')
  @ResponseMessage('Vehicle assignment updated')
  assignDriver(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AssignDriverDto,
  ) {
    return this.vehicles.assignDriver(user.companyId!, id, dto, user.id);
  }
}
