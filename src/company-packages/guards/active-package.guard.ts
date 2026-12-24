import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import { CompanyPackagesService } from '../company-packages.service';
import { ALLOW_BETWEEN_PACKAGES_KEY } from '../decorators/allow-between-packages.decorator';
import { PackageState } from '../types/package-state';

/** The company has to buy a package, and may. While paused it can't: only a super admin ends that. */
const BETWEEN_PACKAGES: PackageState[] = [
  PackageState.EXPIRED,
  PackageState.CANCELLED,
];

/**
 * Use with @UseGuards(ActivePackageGuard) on routes that need an active company package.
 * Super admins (no company) always pass. The module using it must import CompanyPackagesModule.
 */
@Injectable()
export class ActivePackageGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly companyPackages: CompanyPackagesService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const { user } = ctx.switchToHttp().getRequest<Request>();
    if (!user?.companyId) return true; // super admin

    const current = await this.companyPackages.getCurrent(user.companyId);
    if (current?.isActive) return true;
    if (
      current &&
      BETWEEN_PACKAGES.includes(current.state) &&
      this.reflector.get<boolean>(ALLOW_BETWEEN_PACKAGES_KEY, ctx.getHandler())
    ) {
      return true;
    }

    throw new ForbiddenException({
      message: 'Your company has no active package',
      errorCode: 'NO_ACTIVE_PACKAGE',
    });
  }
}
