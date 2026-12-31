import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsDate, IsOptional, IsString, MaxLength } from 'class-validator';
import { Trim } from '../../common/transformers/trim.transform';

export class CreateLeaveDto {
  @ApiProperty()
  @Type(() => Date)
  @IsDate()
  startsAt!: Date;

  @ApiProperty({ description: 'The moment they are back' })
  @Type(() => Date)
  @IsDate()
  endsAt!: Date;

  @ApiPropertyOptional({ example: 'Vacation' })
  @Trim()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  reason?: string;
}
