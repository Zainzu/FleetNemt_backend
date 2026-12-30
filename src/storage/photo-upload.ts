import {
  applyDecorators,
  BadRequestException,
  Injectable,
  PipeTransform,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiConsumes } from '@nestjs/swagger';

/** The app resizes photos before sending them (about 300 KB), so this is generous. */
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

/** A route that takes one photo, in the form field "photo". Read it with @UploadedFile(JpegPipe). */
export const PhotoUpload = () =>
  applyDecorators(
    UseInterceptors(
      FileInterceptor('photo', {
        limits: { fileSize: MAX_PHOTO_BYTES, files: 1 },
      }),
    ),
    ApiConsumes('multipart/form-data'),
    ApiBody({
      schema: {
        type: 'object',
        properties: { photo: { type: 'string', format: 'binary' } },
      },
    }),
  );

/** Looks at the bytes themselves: the file name and type are whatever the client says. */
@Injectable()
export class JpegPipe implements PipeTransform {
  transform(file?: { buffer: Buffer }): Buffer {
    const photo = file?.buffer;
    if (photo?.subarray(0, 3).toString('hex') !== 'ffd8ff') {
      throw new BadRequestException('Send the photo as a JPEG');
    }
    return photo;
  }
}
