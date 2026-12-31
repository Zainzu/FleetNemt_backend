import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, IsUUID, MaxLength } from 'class-validator';
import { Trim } from '../../common/transformers/trim.transform';

export class CreateVehicleIssueDto {
  @ApiProperty()
  @IsUUID()
  vehicleId!: string;

  @ApiProperty({ example: 'Oil change due' })
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  description!: string;
}
