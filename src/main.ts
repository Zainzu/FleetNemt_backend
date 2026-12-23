import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { setupApp } from './app.setup';
import { AppConfiguration } from './config/configuration.interface';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const config = app.get(ConfigService<AppConfiguration, true>);

  setupApp(app);
  app.enableCors({
    origin: config.get('app.corsOrigins', { infer: true }),
    credentials: true, // lets the browser send the refresh cookie
  });

  const swaggerConfig = new DocumentBuilder()
    .setTitle('FleetNemt API')
    .addBearerAuth()
    .build();

  const document = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup('swagger', app, document);

  await app.listen(config.get('app.port', { infer: true }));
}
void bootstrap();
