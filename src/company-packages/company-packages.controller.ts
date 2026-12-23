import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import type { AuthUser } from '../auth/types/auth-user';
import { ResponseMessage } from '../common/decorators/response-message.decorator';
import { PaginationQueryDto } from '../common/dto/pagination-query.dto';
import { UserRole } from '../generated/prisma/client';
import { CompanyPackagesService } from './company-packages.service';
import { PurchasePackageDto } from './dto/purchase-package.dto';

/** A company admin manages their own company's package. COMPANY_ADMIN always has a companyId (DB CHECK). */
@ApiTags('Company Packages')
@ApiBearerAuth()
@Roles(UserRole.COMPANY_ADMIN)
@Controller('company-packages')
export class CompanyPackagesController {
  constructor(private readonly companyPackages: CompanyPackagesService) {}

  @Post()
  @ResponseMessage('Package activated')
  purchase(@CurrentUser() user: AuthUser, @Body() dto: PurchasePackageDto) {
    return this.companyPackages.purchase(user.companyId!, dto.packageId, user);
  }

  @Get('current')
  current(@CurrentUser() user: AuthUser) {
    return this.companyPackages.getCurrent(user.companyId!);
  }

  /** Active drivers, to compare with the limits of the packages on sale. */
  @Get('driver-usage')
  driverUsage(@CurrentUser() user: AuthUser) {
    return this.companyPackages.getDriverUsage(user.companyId!);
  }

  @Get()
  findAll(@CurrentUser() user: AuthUser, @Query() query: PaginationQueryDto) {
    return this.companyPackages.findAll(user.companyId!, query);
  }
}
