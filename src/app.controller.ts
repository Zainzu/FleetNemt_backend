import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  NotFoundException,
  Post,
  UnauthorizedException,
} from '@nestjs/common';
import { IsInt, IsNotEmpty, IsString, Min } from 'class-validator';
import { AppService } from './app.service';
import { Public } from './auth/decorators/public.decorator';
import { ResponseMessage } from './common/decorators/response-message.decorator';
import { paginate } from './common/responses/paginated.result';
import { SuccessResponse } from './common/responses/success.response';

// Dummy DTO for testing validation errors (remove later)
class TestCreateTripDto {
  @IsString()
  @IsNotEmpty()
  patientName!: string;

  @IsInt()
  @Min(1)
  passengers!: number;
}

// Test routes stay open until they're removed.
@Public()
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

  // ---- Dummy error routes for testing the error shape (remove later) ----

  // 404 -> { success: false, statusCode: 404, message: 'Trip not found' }
  @Get('test/not-found')
  @ResponseMessage('Trip cancelled')
  testNotFound() {
    throw new NotFoundException('Trip not found');
  }

  // 401 -> not logged in / bad token
  @Get('test/unauthenticated')
  testUnauthenticated() {
    throw new UnauthorizedException('Invalid or expired token');
  }

  // 403 -> logged in but no permission
  @Get('test/forbidden')
  testForbidden() {
    throw new ForbiddenException('You cannot access this trip');
  }

  // 400 with a single message
  @Get('test/bad-request')
  testBadRequest() {
    throw new BadRequestException('Pickup time must be in the future');
  }

  // 400 with several messages thrown from code
  @Get('test/bad-request-many')
  testBadRequestMany() {
    throw new BadRequestException([
      'Pickup is required',
      'Dropoff is required',
    ]);
  }

  // 400 with an array of messages from ValidationPipe
  @Post('test/validation')
  testValidation(@Body() dto: TestCreateTripDto) {
    return dto;
  }

  // 500 -> client sees "Internal server error", stack goes to server log
  @Get('test/crash')
  testCrash() {
    throw new Error('DB connection lost (secret detail)');
  }
}
