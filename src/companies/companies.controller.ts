import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Roles } from '../auth/decorators/roles.decorator';
import { ResponseMessage } from '../common/decorators/response-message.decorator';
import { PaginationQueryDto } from '../common/dto/pagination-query.dto';
import { UserRole } from '../generated/prisma/client';
import { CompaniesService } from './companies.service';
import { ListCompaniesQueryDto } from './dto/list-companies-query.dto';
import { UpdateCompanyStatusDto } from './dto/update-company-status.dto';

@ApiTags('Companies')
@ApiBearerAuth()
@Roles(UserRole.SUPER_ADMIN)
@Controller('companies')
export class CompaniesController {
  constructor(private readonly companies: CompaniesService) {}

  /** List with company name, first admin, current package and package state. */
  @Get()
  findAll(@Query() query: ListCompaniesQueryDto) {
    return this.companies.findAll(query);
  }

  /** Company details, its admins and its current package. */
  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.companies.findOne(id);
  }

  /** All packages the company has had, newest first. */
  @Get(':id/packages')
  findPackageHistory(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: PaginationQueryDto,
  ) {
    return this.companies.findPackageHistory(id, query);
  }

  /** Suspend (SUSPENDED) or reactivate (ACTIVE) a company. */
  @Patch(':id/status')
  @ResponseMessage('Company status updated')
  updateStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCompanyStatusDto,
  ) {
    return this.companies.updateStatus(id, dto.status);
  }
}
