import { ApiProperty } from '@nestjs/swagger';
import { IsEmail } from 'class-validator';
import { NormalizeEmail } from '../../common/transformers/normalize-email.transform';

export class ResendVerificationDto {
  @ApiProperty()
  @NormalizeEmail()
  @IsEmail()
  email!: string;
}
