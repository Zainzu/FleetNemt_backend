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
import { Public } from '../auth/decorators/public.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import type { AuthUser } from '../auth/types/auth-user';
import { ResponseMessage } from '../common/decorators/response-message.decorator';
import { UserRole } from '../generated/prisma/client';
import { CreatePackageDto } from './dto/create-package.dto';
import { ListPackagesQueryDto } from './dto/list-packages-query.dto';
import { UpdatePackageStatusDto } from './dto/update-package-status.dto';
import { UpdatePackageDto } from './dto/update-package.dto';
import { PackagesService } from './packages.service';

@ApiTags('Packages')
@ApiBearerAuth()
@Roles(UserRole.SUPER_ADMIN)
@Controller('packages')
export class PackagesController {
  constructor(private readonly packages: PackagesService) {}

  @Post()
  @ResponseMessage('Package created')
  create(@CurrentUser() user: AuthUser, @Body() dto: CreatePackageDto) {
    return this.packages.create(dto, user.id);
  }

  @Get()
  findAll(@Query() query: ListPackagesQueryDto) {
    return this.packages.findAll(query);
  }

  // Declared before ':id' so "active" isn't taken as an id.
  @Public()
  @Get('active')
  findActive() {
    return this.packages.findActive();
  }

  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.packages.findOne(id);
  }

  @Patch(':id')
  @ResponseMessage('Package updated')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: UpdatePackageDto,
  ) {
    return this.packages.update(id, dto, user.id);
  }

  @Patch(':id/status')
  @ResponseMessage('Package status updated')
  updateStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: UpdatePackageStatusDto,
  ) {
    return this.packages.updateStatus(id, dto.status, user.id);
  }
}
