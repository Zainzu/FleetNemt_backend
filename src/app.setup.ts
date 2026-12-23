import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { ResponseInterceptor } from './common/interceptors/response.interceptor';

/** Proxy trust, prefix, validation and response format. Shared by main.ts and the e2e tests. */
export function setupApp(app: INestApplication): void {
  // Behind the reverse proxy, req.ip must be the client, not the proxy, or every user shares one
  // rate limit. X-Forwarded-For is only believed when it comes from a private address, so the
  // app's port must not be published directly to the internet.
  (app as NestExpressApplication).set('trust proxy', [
    'loopback',
    'linklocal',
    'uniquelocal',
  ]);

  app.setGlobalPrefix('api');
  app.use(cookieParser()); // fills req.cookies (the web refresh token)
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true, // strip fields not in the DTO
      forbidNonWhitelisted: true, // ...and reply 400 if any were sent
      transform: true, // turn payloads into DTO instances, "5" -> 5 for numbers
    }),
  );
  app.useGlobalInterceptors(new ResponseInterceptor(app.get(Reflector)));
  app.useGlobalFilters(new AllExceptionsFilter());
}
