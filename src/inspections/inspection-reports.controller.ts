import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import type { AuthUser } from '../auth/types/auth-user';
import { ActivePackageGuard } from '../company-packages/guards/active-package.guard';
import { UserRole } from '../generated/prisma/client';
import { ListInspectionsQueryDto } from './dto/list-inspections-query.dto';
import { InspectionReportsService } from './inspection-reports.service';

@ApiTags('Inspections')
@ApiBearerAuth()
@Roles(UserRole.COMPANY_ADMIN)
@UseGuards(ActivePackageGuard)
@Controller('inspections')
export class InspectionReportsController {
  constructor(private readonly reports: InspectionReportsService) {}

  @Get()
  findAll(
    @CurrentUser() user: AuthUser,
    @Query() query: ListInspectionsQueryDto,
  ) {
    return this.reports.findAll(user.companyId!, query);
  }

  @Get('photos/:photoId')
  photo(
    @CurrentUser() user: AuthUser,
    @Param('photoId', ParseUUIDPipe) photoId: string,
  ) {
    return this.reports.readPhoto(user.companyId!, photoId);
  }

  @Get(':id')
  findOne(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.reports.findOne(user.companyId!, id);
  }
}
