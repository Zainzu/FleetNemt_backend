import { ApiProperty } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';

export class PurchasePackageDto {
  @ApiProperty()
  @IsUUID()
  packageId!: string;
}
