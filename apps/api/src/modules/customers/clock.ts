import { Injectable } from '@nestjs/common';

/** The time shopper codes, sessions and limits are measured with. Tests move it. */
@Injectable()
export class ShopperClock {
  now(): number {
    return Date.now();
  }
}
