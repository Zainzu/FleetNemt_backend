import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class MfaCodeDto {
  @ApiProperty({
    example: '123456',
    description: 'From the authenticator app, or a recovery code',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(32)
  code!: string;
}

/** Second step of the super admin login. */
export class VerifyAdminLoginDto extends MfaCodeDto {
  @ApiProperty({ description: 'From the first step' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  mfaToken!: string;
}

/** To confirm it's really the super admin before changing how they log in. */
export class ConfirmIdentityDto extends MfaCodeDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  password!: string;
}
