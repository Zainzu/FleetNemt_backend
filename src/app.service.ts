import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppConfiguration } from './config/configuration.interface';

@Injectable()
export class AppService {

  constructor(private readonly configService: ConfigService<AppConfiguration>){}

  getHello(): string {
    return `Hello World! ${process.env.PORT} || ${ this.configService.get('app.name',{ infer:true }) }`;
  }
}
