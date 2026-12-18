import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { ConfigModule } from '@nestjs/config';
import Joi from 'joi';
import { validationSchema } from './config/validation.schema';
import configuration from './config/configuration';
import { PrismaModule } from './prisma/prisma.module';

@Module({

  imports: [
    ConfigModule.forRoot({
      isGlobal:true,
      load: [configuration],
      validationSchema,
      envFilePath:'.env'
    }),
    PrismaModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
