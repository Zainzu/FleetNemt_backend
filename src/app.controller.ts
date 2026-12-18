import { Controller, Get } from '@nestjs/common';
import { AppService } from './app.service';
import { ResponseMessage } from './common/decorators/response-message.decorator';
import { paginate } from './common/responses/paginated.result';
import { SuccessResponse } from './common/responses/success.response';

@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  @Get()
  getHello(): string {
    return this.appService.getHello();
  }

  // ---- Dummy routes for testing the response shape (remove later) ----

  // { success: true, data: { id, name } }
  @Get('test/plain')
  testPlain() {
    return { id: 1, name: 'Trip A' };
  }

  // { success: true, data: { id, name }, message: 'Trip created' }
  @Get('test/decorator')
  @ResponseMessage('Trip created')
  testDecorator() {
    return { id: 1, name: 'Trip A' };
  }

  // { success: true, data: { id, name }, message: 'Trip updated' }
  @Get('test/inline')
  testInline() {
    return new SuccessResponse({ id: 1, name: 'Trip A' }, 'Trip updated');
  }

  // { success: true, data: null, message: 'Trip cancelled' }
  @Get('test/no-data')
  @ResponseMessage('Trip cancelled')
  testNoData() {
    return;
  }

  // { success: true, data: [...], meta: { page, limit, total, totalPages } }
  @Get('test/paginated')
  testPaginated() {
    const items = [
      { id: 1, name: 'Trip A' },
      { id: 2, name: 'Trip B' },
    ];
    return paginate(items, 25, { page: 1, limit: 2 });
  }
}
