import { isOrderMailKind } from '@storeforge/db';
import { renderMail, type MailRenderer } from '../../platform/mail/index.js';
import { renderOrderMail } from './order-templates.js';

/** The worker's renderer: order mail from this module, everything else from the platform. */
export const renderOutboxMail: MailRenderer = (kind, payload) =>
  isOrderMailKind(kind) ? renderOrderMail(kind, payload) : renderMail(kind, payload);
