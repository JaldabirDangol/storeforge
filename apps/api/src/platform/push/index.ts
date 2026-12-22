import type { PushSenderConfig } from '../config/index.js';
import { createExpoPushClient } from './expo.js';
import type { PushClient } from './types.js';

export { EXPO_BATCH_SIZE, EXPO_PUSH_URL, createExpoPushClient } from './expo.js';
export {
  PushError,
  type PushClient,
  type PushDeliverer,
  type PushMessage,
  type PushTicket,
} from './types.js';

export function createPushClient(config: PushSenderConfig): PushClient {
  return createExpoPushClient(config);
}
