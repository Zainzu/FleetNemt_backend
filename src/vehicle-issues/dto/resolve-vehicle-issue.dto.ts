import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import { Trim } from '../../common/transformers/trim.transform';

export class ResolveVehicleIssueDto {
  @ApiPropertyOptional({ example: 'Brake pads replaced' })
  @Trim()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  resolution?: string;
}
