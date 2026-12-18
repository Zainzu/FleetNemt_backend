import { Controller, Get } from '@nestjs/common';
import { Public } from './auth/decorators/public.decorator';

@Public()
@Controller()
export class AppController {
  @Get()
  healthCheck(): string {
    return 'Server is running';
  }
}
