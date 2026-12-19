import { ApiProperty } from '@nestjs/swagger';
import { IsEnum } from 'class-validator';
import { CompanyStatus } from '../../generated/prisma/client';

export class UpdateCompanyStatusDto {
  @ApiProperty({ enum: CompanyStatus, example: CompanyStatus.SUSPENDED })
  @IsEnum(CompanyStatus)
  status!: CompanyStatus;
}
