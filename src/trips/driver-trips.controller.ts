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
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import type { AuthUser } from '../auth/types/auth-user';
import { ResponseMessage } from '../common/decorators/response-message.decorator';
import { UserRole } from '../generated/prisma/client';
import { DriverTripsService } from './driver-trips.service';
import { ListDriverTripsQueryDto } from './dto/list-driver-trips-query.dto';
import { UpdateTripStatusDto } from './dto/update-trip-status.dto';

@ApiTags('Driver app - Trips')
@ApiBearerAuth()
@Roles(UserRole.DRIVER)
@Controller('driver/trips')
export class DriverTripsController {
  constructor(private readonly trips: DriverTripsService) {}

  @Get()
  findAll(
    @CurrentUser() user: AuthUser,
    @Query() query: ListDriverTripsQueryDto,
  ) {
    return this.trips.findAll(user.id, query);
  }

  @Get(':id')
  findOne(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.trips.findOne(user.id, id);
  }

  @Post(':id/open')
  @HttpCode(HttpStatus.OK)
  open(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.trips.open(user, id);
  }

  @Post(':id/status')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Trip updated')
  updateStatus(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateTripStatusDto,
  ) {
    return this.trips.updateStatus(user, id, dto.status);
  }
}
