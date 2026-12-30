import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  UploadedFile,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import type { AuthUser } from '../auth/types/auth-user';
import { ResponseMessage } from '../common/decorators/response-message.decorator';
import { UserRole } from '../generated/prisma/client';
import { JpegPipe, PhotoUpload } from '../storage/photo-upload';
import { CHECKLIST } from './checklist';
import { SubmitInspectionDto } from './dto/submit-inspection.dto';
import { InspectionsService } from './inspections.service';

/**
 * Pre-trip inspections from the driver app. Photos go first, one by one, then the inspection that
 * names them. The app makes the ids, so after a lost connection it can safely send all of it again.
 */
@ApiTags('Driver app - Inspections')
@ApiBearerAuth()
@Roles(UserRole.DRIVER)
@Controller('driver/inspections')
export class InspectionsController {
  constructor(private readonly inspections: InspectionsService) {}

  @Get('checklist')
  checklist() {
    return CHECKLIST;
  }

  @PhotoUpload()
  @Put('photos/:id')
  @ResponseMessage('Photo uploaded')
  uploadPhoto(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile(JpegPipe) photo: Buffer,
  ) {
    return this.inspections.savePhoto(user.id, id, photo);
  }

  @Post()
  @ResponseMessage('Inspection submitted')
  submit(@CurrentUser() user: AuthUser, @Body() dto: SubmitInspectionDto) {
    return this.inspections.submit(user, dto);
  }
}
