import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Request } from 'express';
import { CompanyPackagesService } from '../company-packages.service';

/**
 * Use with @UseGuards(ActivePackageGuard) on routes that need an active company package.
 * Super admins (no company) always pass. The module using it must import CompanyPackagesModule.
 */
@Injectable()
export class ActivePackageGuard implements CanActivate {
  constructor(private readonly companyPackages: CompanyPackagesService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const { user } = ctx.switchToHttp().getRequest<Request>();
    if (!user?.companyId) return true; // super admin

    if (await this.companyPackages.hasActivePackage(user.companyId)) {
      return true;
    }

    throw new ForbiddenException({
      message: 'Your company has no active package',
      errorCode: 'NO_ACTIVE_PACKAGE',
    });
  }
}
