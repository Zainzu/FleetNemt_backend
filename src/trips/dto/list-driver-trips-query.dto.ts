import { ApiProperty } from '@nestjs/swagger';
import { IsIn } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';

export class ListDriverTripsQueryDto extends PaginationQueryDto {
  @ApiProperty({
    enum: ['open', 'past'],
    description: 'open: the current one and upcoming ones, soonest first',
  })
  @IsIn(['open', 'past'])
  show: 'open' | 'past' = 'open';
}
