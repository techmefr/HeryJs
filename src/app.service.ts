import { Injectable } from '@nestjs/common';

@Injectable()
export class AppService {
  getBanner(): string {
    return 'HeryJs';
  }
}
