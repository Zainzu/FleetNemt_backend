import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString } from 'class-validator';

export class RefreshTokenDto {
  @ApiPropertyOptional({
    description: 'Mobile only. Web clients send the httpOnly cookie instead.',
  })
  @IsOptional()
  @IsString()
  refreshToken?: string;
}
