import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import type { AuthUser } from '../auth/types/auth-user';
import { ResponseMessage } from '../common/decorators/response-message.decorator';
import { PaginationQueryDto } from '../common/dto/pagination-query.dto';
import { CompanyPackagesService } from '../company-packages/company-packages.service';
import { PurchasePackageDto } from '../company-packages/dto/purchase-package.dto';
import { UpdateSubscriptionDto } from '../company-packages/dto/update-subscription.dto';
import { UserRole } from '../generated/prisma/client';
import { CompaniesService } from './companies.service';
import { CreateCompanyDto } from './dto/create-company.dto';
import { ListCompaniesQueryDto } from './dto/list-companies-query.dto';
import { UpdateCompanyDto } from './dto/update-company.dto';
import { UpdateCompanyStatusDto } from './dto/update-company-status.dto';

@ApiTags('Companies')
@ApiBearerAuth()
@Roles(UserRole.SUPER_ADMIN)
@Controller('companies')
export class CompaniesController {
  constructor(
    private readonly companies: CompaniesService,
    private readonly companyPackages: CompanyPackagesService,
  ) {}

  /** Creates a company and emails its admin a link to set their password. */
  @Post()
  @ResponseMessage('Company created')
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateCompanyDto) {
    return this.companies.create(dto, user.id);
  }

  /** List with company name, first admin, current package, package state and active drivers. */
  @Get()
  findAll(@Query() query: ListCompaniesQueryDto) {
    return this.companies.findAll(query);
  }

  /**
   * A company admin edits their own company. The id comes from the logged-in user, never from the
   * request. Must stay above the ':id' routes, or "mine" would be read as an id.
   */
  @Patch('mine')
  @Roles(UserRole.COMPANY_ADMIN)
  @ResponseMessage('Company updated')
  updateMine(@CurrentUser() user: AuthUser, @Body() dto: UpdateCompanyDto) {
    return this.companies.update(user.companyId!, dto, user.id);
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

  /** Starts a package for the company right away, replacing the one it has. */
  @Post(':id/packages')
  @ResponseMessage('Package activated')
  activatePackage(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: PurchasePackageDto,
  ) {
    return this.companyPackages.purchase(id, dto.packageId, user);
  }

  /** Extend, pause, resume or cancel the company's current package. */
  @Patch(':id/subscription')
  @ResponseMessage('Subscription updated')
  updateSubscription(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: UpdateSubscriptionDto,
  ) {
    return this.companyPackages.updateSubscription(id, dto, user.id);
  }

  /** What super admins did to the company's packages, newest first. */
  @Get(':id/subscription-history')
  findSubscriptionHistory(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: PaginationQueryDto,
  ) {
    return this.companies.findSubscriptionHistory(id, query);
  }

  /** Status changes with who, when and why, newest first. */
  @Get(':id/status-history')
  findStatusHistory(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: PaginationQueryDto,
  ) {
    return this.companies.findStatusHistory(id, query);
  }

  /** Emails a new link to an admin who hasn't accepted their invitation. */
  @Post(':id/invitation')
  @ResponseMessage('Invitation processed')
  resendInvitation(@Param('id', ParseUUIDPipe) id: string) {
    return this.companies.resendInvitation(id);
  }

  @Patch(':id')
  @ResponseMessage('Company updated')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: UpdateCompanyDto,
  ) {
    return this.companies.update(id, dto, user.id);
  }

  /** Suspend, deactivate or reactivate (ACTIVE) a company. */
  @Patch(':id/status')
  @ResponseMessage('Company status updated')
  updateStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: UpdateCompanyStatusDto,
  ) {
    return this.companies.updateStatus(id, dto, user.id);
  }
}
