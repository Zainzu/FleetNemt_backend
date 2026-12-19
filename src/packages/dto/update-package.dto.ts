import { PartialType } from '@nestjs/swagger';
import { CreatePackageDto } from './create-package.dto';

/** Same fields and rules as create, all optional. */
export class UpdatePackageDto extends PartialType(CreatePackageDto) {}
