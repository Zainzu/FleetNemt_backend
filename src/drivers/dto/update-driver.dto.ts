import { OmitType, PartialType } from '@nestjs/swagger';
import { CreateDriverDto } from './create-driver.dto';

/** firstName, lastName, phone: all optional, same rules as create. Email is not editable. */
export class UpdateDriverDto extends PartialType(
  OmitType(CreateDriverDto, ['email'] as const),
) {}
