import { Global, Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { NotificationsModule } from '../notifications/notifications.module';
import { ChangesService } from './changes.service';
import { RealtimeController } from './realtime.controller';
import { RealtimeInterceptor } from './realtime.interceptor';
import { RealtimeService } from './realtime.service';

/** Global, like ActivityModule: used wherever trips and vehicles change. */
@Global()
@Module({
  imports: [NotificationsModule],
  controllers: [RealtimeController],
  providers: [
    ChangesService,
    RealtimeService,
    { provide: APP_INTERCEPTOR, useClass: RealtimeInterceptor },
  ],
  exports: [ChangesService],
})
export class ChangesModule {}
