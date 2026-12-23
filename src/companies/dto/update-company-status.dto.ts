import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { Trim } from '../../common/transformers/trim.transform';
import { CompanyStatus } from '../../generated/prisma/client';

export class UpdateCompanyStatusDto {
  @ApiProperty({ enum: CompanyStatus, example: CompanyStatus.SUSPENDED })
  @IsEnum(CompanyStatus)
  status!: CompanyStatus;

  @ApiPropertyOptional({
    example: 'Invoice overdue',
    description: 'Kept in the status history',
  })
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(500)
  reason?: string;
}
