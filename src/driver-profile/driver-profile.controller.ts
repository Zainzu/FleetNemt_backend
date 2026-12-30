import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UploadedFile,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import type { AuthUser } from '../auth/types/auth-user';
import { ResponseMessage } from '../common/decorators/response-message.decorator';
import { UserRole } from '../generated/prisma/client';
import { JpegPipe, PhotoUpload } from '../storage/photo-upload';
import { DriverProfileService } from './driver-profile.service';
import { UpdateDriverProfileDto } from './dto/update-driver-profile.dto';

/** The driver's own profile in the app. Whose it is always comes from the token. */
@ApiTags('Driver app - Profile')
@ApiBearerAuth()
@Roles(UserRole.DRIVER)
@Controller('driver/profile')
export class DriverProfileController {
  constructor(private readonly profiles: DriverProfileService) {}

  /** With the vehicle they drive now, or null. */
  @Get()
  get(@CurrentUser() user: AuthUser) {
    return this.profiles.get(user.id);
  }

  @Patch()
  @ResponseMessage('Profile updated')
  update(@CurrentUser() user: AuthUser, @Body() dto: UpdateDriverProfileDto) {
    return this.profiles.update(user, dto);
  }

  @PhotoUpload()
  @Post('photo')
  @ResponseMessage('Profile picture updated')
  setPhoto(
    @CurrentUser() user: AuthUser,
    @UploadedFile(JpegPipe) photo: Buffer,
  ) {
    return this.profiles.setPhoto(user.id, photo);
  }

  @Get('photo/:photoId')
  photo(
    @CurrentUser() user: AuthUser,
    @Param('photoId', ParseUUIDPipe) photoId: string,
  ) {
    return this.profiles.readPhoto(user.id, photoId);
  }
}
