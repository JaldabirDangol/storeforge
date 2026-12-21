import { Logger, type LoggerService } from '@nestjs/common';
import type { SmsSenderConfig } from '../config/index.js';
import { createSparrowSender } from './sparrow.js';
import type { SmsSender } from './types.js';

export { takeSmsBudget, type SmsLimits } from './budget.js';
export { createSparrowSender, SPARROW_DEFAULT_URL } from './sparrow.js';
export { renderSms } from './templates.js';
export { SmsError, type SmsMessage, type SmsSender } from './types.js';

/**
 * Development only (refused in production): writes the message, code included, to the worker's
 * log instead of sending it.
 */
export function createLogSender(logger: Pick<LoggerService, 'log'> = new Logger('Sms')): SmsSender {
  return {
    async send({ to, text }) {
      logger.log({ msg: 'sms not sent (log driver)', recipient: `…${to.slice(-3)}`, text });
    },
  };
}

export function createSmsSender(config: SmsSenderConfig): SmsSender {
  return config.driver === 'log' ? createLogSender() : createSparrowSender(config);
}
