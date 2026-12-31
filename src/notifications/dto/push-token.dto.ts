import { ApiProperty } from '@nestjs/swagger';
import { Matches } from 'class-validator';

export class PushTokenDto {
  @ApiProperty({ example: 'ExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx]' })
  @Matches(/^Expo(nent)?PushToken\[[\w-]{1,200}\]$/)
  token!: string;
}
