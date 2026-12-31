import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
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
import { ActivePackageGuard } from '../company-packages/guards/active-package.guard';
import { UserRole } from '../generated/prisma/client';
import { AllowWhileImpersonating } from '../impersonation/decorators/allow-while-impersonating.decorator';
import { AssignTripDto } from './dto/assign-trip.dto';
import { AvailabilityQueryDto } from './dto/availability-query.dto';
import { CancelTripDto } from './dto/cancel-trip.dto';
import { ListTripsQueryDto } from './dto/list-trips-query.dto';
import { ReviewInspectionDto } from './dto/review-inspection.dto';
import { SaveTripDto } from './dto/save-trip.dto';
import { TripAssignmentsService } from './trip-assignments.service';
import { TripsService } from './trips.service';

/** A company admin plans and follows their own company's trips, like VehiclesController. */
@ApiTags('Trips')
@ApiBearerAuth()
@Roles(UserRole.COMPANY_ADMIN)
@UseGuards(ActivePackageGuard)
@Controller('trips')
export class TripsController {
  constructor(
    private readonly trips: TripsService,
    private readonly assignments: TripAssignmentsService,
  ) {}

  @AllowWhileImpersonating()
  @Post()
  @ResponseMessage('Trip created')
  create(@CurrentUser() user: AuthUser, @Body() dto: SaveTripDto) {
    return this.trips.create(user.companyId!, dto, user.id);
  }

  @Get()
  findAll(@CurrentUser() user: AuthUser, @Query() query: ListTripsQueryDto) {
    return this.trips.findAll(user.companyId!, query);
  }

  @Get('summary')
  summary(@CurrentUser() user: AuthUser) {
    return this.trips.summary(user.companyId!);
  }

  @Get('availability')
  availability(
    @CurrentUser() user: AuthUser,
    @Query() query: AvailabilityQueryDto,
  ) {
    return this.assignments.availability(user.companyId!, query);
  }

  @Get(':id')
  findOne(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.trips.findOne(user.companyId!, id);
  }

  @AllowWhileImpersonating()
  @Patch(':id')
  @ResponseMessage('Trip updated')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SaveTripDto,
  ) {
    return this.trips.update(user.companyId!, id, dto, user.id);
  }

  @AllowWhileImpersonating()
  @Post(':id/assign')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Trip assigned')
  assign(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AssignTripDto,
  ) {
    return this.assignments.assign(user.companyId!, id, dto, user.id);
  }

  @Post(':id/unassign')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Trip unassigned')
  unassign(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.assignments.unassign(user.companyId!, id, user.id);
  }

  @Post(':id/inspection-review')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Inspection reviewed')
  review(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReviewInspectionDto,
  ) {
    return this.assignments.review(user.companyId!, id, dto, user.id);
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Trip cancelled')
  cancel(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CancelTripDto,
  ) {
    return this.trips.cancel(user.companyId!, id, dto.reason, user.id);
  }
}
