import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import { Trim } from '../../common/transformers/trim.transform';
import { CompanyStatus } from '../../generated/prisma/client';
import { PackageState } from '../../company-packages/types/package-state';

export class ListCompaniesQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({
    description: 'Matches company name, or admin name / email',
  })
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(100)
  search?: string;

  @ApiPropertyOptional({ enum: CompanyStatus })
  @IsOptional()
  @IsEnum(CompanyStatus)
  status?: CompanyStatus;

  @ApiPropertyOptional({ enum: Object.values(PackageState) })
  @IsOptional()
  @IsIn(Object.values(PackageState))
  packageState?: PackageState;
}
