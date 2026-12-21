import { isOrderMailKind } from '@storeforge/db';
import { renderMail, type MailRenderer } from '../../platform/mail/index.js';
import { renderOrderMail } from './order-templates.js';
import { renderLowStockMail } from './stock-mail.js';

/** The worker's renderer: order mail from this module, everything else from the platform. */
export const renderOutboxMail: MailRenderer = (kind, payload) => {
  if (isOrderMailKind(kind)) return renderOrderMail(kind, payload);
  return kind === 'low-stock' ? renderLowStockMail(payload) : renderMail(kind, payload);
};
