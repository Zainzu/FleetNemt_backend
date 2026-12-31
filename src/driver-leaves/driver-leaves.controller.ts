import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import type { AuthUser } from '../auth/types/auth-user';
import { ResponseMessage } from '../common/decorators/response-message.decorator';
import { ActivePackageGuard } from '../company-packages/guards/active-package.guard';
import { UserRole } from '../generated/prisma/client';
import { DriverLeavesService } from './driver-leaves.service';
import { CreateLeaveDto } from './dto/create-leave.dto';

@ApiTags('Driver leave')
@ApiBearerAuth()
@Roles(UserRole.COMPANY_ADMIN)
@UseGuards(ActivePackageGuard)
@Controller('drivers/:driverId/leaves')
export class DriverLeavesController {
  constructor(private readonly leaves: DriverLeavesService) {}

  @Get()
  findAll(
    @CurrentUser() user: AuthUser,
    @Param('driverId', ParseUUIDPipe) driverId: string,
  ) {
    return this.leaves.findAll(user.companyId!, driverId);
  }

  @Post()
  @ResponseMessage('Leave added')
  create(
    @CurrentUser() user: AuthUser,
    @Param('driverId', ParseUUIDPipe) driverId: string,
    @Body() dto: CreateLeaveDto,
  ) {
    return this.leaves.create(user.companyId!, driverId, dto, user.id);
  }

  @Delete(':id')
  @ResponseMessage('Leave removed')
  remove(
    @CurrentUser() user: AuthUser,
    @Param('driverId', ParseUUIDPipe) driverId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.leaves.remove(user.companyId!, driverId, id, user.id);
  }
}
