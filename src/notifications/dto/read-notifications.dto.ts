import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsUUID } from 'class-validator';

export class ReadNotificationsDto {
  @ApiPropertyOptional({ description: 'Only this one. Without it: all' })
  @IsOptional()
  @IsUUID()
  id?: string;
}
