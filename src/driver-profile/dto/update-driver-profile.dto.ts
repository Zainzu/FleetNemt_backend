import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsISO8601,
  IsString,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { Trim } from '../../common/transformers/trim.transform';

/** Skips fields that weren't sent, and empty ones: those remove the value. */
const IfFilled = () =>
  ValidateIf((_, value) => value !== undefined && value !== '');

const IsPhone = () =>
  Matches(/^\+?[\d\s().-]{7,20}$/, {
    message: '$property must be a phone number',
  });

const IsDay = () => (target: object, key: string) => {
  Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: '$property must be a date like 2027-05-31',
  })(target, key);
  IsISO8601({ strict: true })(target, key); // refuses 2027-02-31
};

/**
 * All optional: the app sends one section at a time. An empty string removes the value.
 * Not here: name and email, which the company manages.
 */
export class UpdateDriverProfileDto {
  @ApiPropertyOptional({ example: '+1 555 123 4567' })
  @Trim()
  @IfFilled()
  @IsPhone()
  @MaxLength(20)
  phone?: string;

  @ApiPropertyOptional({ example: '1990-04-12' })
  @IfFilled()
  @IsDay()
  dateOfBirth?: string;

  @ApiPropertyOptional()
  @Trim()
  @IfFilled()
  @IsString()
  @MaxLength(200)
  address?: string;

  @ApiPropertyOptional()
  @Trim()
  @IfFilled()
  @IsString()
  @MaxLength(100)
  emergencyName?: string;

  @ApiPropertyOptional()
  @Trim()
  @IfFilled()
  @IsPhone()
  @MaxLength(20)
  emergencyPhone?: string;

  @ApiPropertyOptional({ example: 'Sister' })
  @Trim()
  @IfFilled()
  @IsString()
  @MaxLength(50)
  emergencyRelation?: string;

  @ApiPropertyOptional()
  @Trim()
  @IfFilled()
  @IsString()
  @MaxLength(30)
  licenceNumber?: string;

  /** May be in the past: the app then warns that the licence has expired. */
  @ApiPropertyOptional({ example: '2029-08-31' })
  @IfFilled()
  @IsDay()
  licenceExpiresOn?: string;
}
