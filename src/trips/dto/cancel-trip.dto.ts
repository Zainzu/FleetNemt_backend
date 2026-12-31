import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { Trim } from '../../common/transformers/trim.transform';

export class CancelTripDto {
  @ApiProperty({ example: 'Customer cancelled the appointment' })
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  reason!: string;
}
