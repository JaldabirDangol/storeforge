import { isOrderMailKind } from '@storeforge/db';
import { renderMail, type MailRenderer } from '../../platform/mail/index.js';
import { renderOrderMail } from './order-templates.js';
import { renderReturnMail } from './return-mail.js';
import { renderLowStockMail } from './stock-mail.js';
import { renderSupportMail } from './support-mail.js';

/** The worker's renderer: order mail from this module, everything else from the platform. */
export const renderOutboxMail: MailRenderer = (kind, payload) => {
  if (isOrderMailKind(kind)) return renderOrderMail(kind, payload);
  if (kind === 'return-update' || kind === 'return-new') {
    if (!payload.returned) throw new Error(`${kind} mail without its return`);
    return renderReturnMail(kind, payload.to, payload.returned);
  }
  if (kind === 'support-shopper' || kind === 'support-staff') {
    return renderSupportMail(kind, payload);
  }
  return kind === 'low-stock' ? renderLowStockMail(payload) : renderMail(kind, payload);
};
