import { Inject, Injectable } from '@nestjs/common';
import { tenantSettings, type OnlinePaymentMethod, type TenantTx } from '@storeforge/db';
import { createHmac } from 'node:crypto';
import { APP_CONFIG, type AppConfig, type PaymentsConfig } from '../../platform/config/index.js';

/**
 * The payment providers, each written from its official documentation:
 * - Khalti: https://docs.khalti.com/khalti-epayment/ and https://docs.khalti.com/api/refund/
 * - eSewa: https://developer.esewa.com.np/pages/Epay (ePay v2)
 *
 * Fonepay publishes no integration documentation, so there is none here.
 *
 * Nothing a shopper's browser brings back from a provider is read: every answer about money comes
 * from the status check, made by this server.
 */

/** How long one call to a provider may take. */
const TIMEOUT_MS = 10_000;

export type Redirect =
  { type: 'redirect'; url: string } | { type: 'form'; url: string; fields: Record<string, string> };

export interface StartInput {
  attemptId: string;
  orderNumber: number;
  /** Paisa. */
  amount: number;
  returnUrl: string;
  websiteUrl: string;
}

export interface Started {
  providerRef: string;
  redirect: Redirect;
  /** After this the provider no longer takes the money on this attempt. */
  expiresAt: Date;
}

/**
 * `paid` money taken; `failed` it will not be; `unpaid` not yet (over once the attempt has
 * expired); `held` the provider has not decided, so nothing may be given up; `refunded` taken and
 * sent back; `unknown` no usable answer.
 */
export type CheckOutcome = 'paid' | 'failed' | 'unpaid' | 'held' | 'refunded' | 'unknown';

export interface CheckResult {
  outcome: CheckOutcome;
  /** The provider's status word. */
  status: string | null;
  /** Paisa, as the provider reports it. */
  amount: number | null;
  transactionId: string | null;
}

export interface RefundRequestToProvider {
  transactionId: string;
  amount: number;
  /** The whole payment is being sent back. */
  full: boolean;
  mobile?: string | undefined;
}

export interface RefundOutcome {
  /** `unknown`: the request may or may not have been carried out. */
  outcome: 'refunded' | 'failed' | 'unknown';
  message: string | null;
}

export interface PaymentProvider {
  readonly id: OnlinePaymentMethod;
  readonly mode: 'test' | 'live';
  /** Paisa. */
  readonly minAmount: number;
  start(input: StartInput): Promise<Started>;
  /** Never throws: no answer is `unknown`. */
  check(attempt: { providerRef: string; amount: number }): Promise<CheckResult>;
  /** Only where the provider has a refund API. */
  refund?(input: RefundRequestToProvider): Promise<RefundOutcome>;
}

const UNKNOWN: CheckResult = {
  outcome: 'unknown',
  status: null,
  amount: null,
  transactionId: null,
};

const text = (value: unknown): string | null =>
  typeof value === 'string' && value !== '' ? value.slice(0, 200) : null;

async function call(url: string, init: RequestInit): Promise<{ status: number; body: unknown }> {
  const res = await fetch(url, {
    ...init,
    redirect: 'error',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const body = (await res.json().catch(() => null)) as unknown;
  return { status: res.status, body };
}

const record = (body: unknown): Record<string, unknown> =>
  typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};

const KHALTI = {
  test: 'https://dev.khalti.com/api/',
  live: 'https://khalti.com/api/',
} as const;

export class Khalti implements PaymentProvider {
  readonly id = 'khalti';
  /** "Amount should be greater than Rs. 10, that is 1000 paisa." */
  readonly minAmount = 1000;

  constructor(private readonly settings: NonNullable<PaymentsConfig['khalti']>) {}

  get mode() {
    return this.settings.mode;
  }

  async start(input: StartInput): Promise<Started> {
    const { status, body } = await this.post('v2/epayment/initiate/', {
      return_url: input.returnUrl,
      website_url: input.websiteUrl,
      amount: input.amount,
      purchase_order_id: input.attemptId,
      purchase_order_name: `Order #${input.orderNumber}`,
    });
    const reply = record(body);
    const pidx = text(reply.pidx);
    const url = typeof reply.payment_url === 'string' ? reply.payment_url : '';
    if (status !== 200 || !pidx || !url.startsWith('https://')) {
      throw new Error(`Khalti refused to start a payment (HTTP ${status})`);
    }
    const expires = Date.parse(String(reply.expires_at));
    return {
      providerRef: pidx,
      redirect: { type: 'redirect', url },
      // Links live 60 minutes in production, when the reply says nothing.
      expiresAt: new Date(Number.isNaN(expires) ? Date.now() + 60 * 60_000 : expires),
    };
  }

  async check({ providerRef }: { providerRef: string }): Promise<CheckResult> {
    try {
      // Expired and cancelled payments answer 400 with the same body, so the status is read.
      const { body } = await this.post('v2/epayment/lookup/', { pidx: providerRef });
      const reply = record(body);
      const status = text(reply.status);
      if (!status || reply.pidx !== providerRef) return UNKNOWN;
      const word = status.toLowerCase();
      const outcome: CheckOutcome =
        word === 'refunded' || word === 'partially refunded' || reply.refunded === true
          ? 'refunded'
          : word === 'completed'
            ? 'paid'
            : word === 'initiated'
              ? 'unpaid'
              : ['expired', 'user canceled', 'canceled', 'failed'].includes(word)
                ? 'failed'
                : // "Pending", and anything else: hold and contact Khalti.
                  'held';
      return {
        outcome,
        status,
        amount: typeof reply.total_amount === 'number' ? reply.total_amount : null,
        transactionId: text(reply.transaction_id),
      };
    } catch {
      return UNKNOWN;
    }
  }

  async refund(input: RefundRequestToProvider): Promise<RefundOutcome> {
    try {
      const { status, body } = await this.post(
        `merchant-transaction/${encodeURIComponent(input.transactionId)}/refund/`,
        {
          ...(input.mobile ? { mobile: input.mobile } : {}),
          ...(input.full ? {} : { amount: input.amount }),
        },
      );
      const detail = text(record(body).detail);
      if (status === 200) return { outcome: 'refunded', message: detail };
      const message = detail ?? (body ? JSON.stringify(body).slice(0, 200) : `HTTP ${status}`);
      return { outcome: status >= 400 && status < 500 ? 'failed' : 'unknown', message };
    } catch {
      return { outcome: 'unknown', message: 'No answer from Khalti' };
    }
  }

  private post(path: string, body: unknown) {
    return call(`${KHALTI[this.mode]}${path}`, {
      method: 'POST',
      headers: {
        authorization: `Key ${this.settings.secretKey}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify(body),
    });
  }
}

const ESEWA = {
  test: {
    form: 'https://rc-epay.esewa.com.np/api/epay/main/v2/form',
    status: 'https://rc.esewa.com.np/api/epay/transaction/status/',
  },
  live: {
    form: 'https://epay.esewa.com.np/api/epay/main/v2/form',
    status: 'https://epay.esewa.com.np/api/epay/transaction/status/',
  },
} as const;

/** eSewa counts in rupees: 100000 paisa is `1000`, 100050 is `1000.50`. */
export function rupees(paisa: number): string {
  const rest = paisa % 100;
  const whole = String((paisa - rest) / 100);
  return rest === 0 ? whole : `${whole}.${String(rest).padStart(2, '0')}`;
}

/** Base64 HMAC-SHA256 over `name=value` pairs, comma separated, in the order signed. */
export function esewaSignature(secretKey: string, fields: [string, string][]): string {
  const message = fields.map(([name, value]) => `${name}=${value}`).join(',');
  return createHmac('sha256', secretKey).update(message).digest('base64');
}

export class Esewa implements PaymentProvider {
  readonly id = 'esewa';
  readonly minAmount = 100;

  constructor(private readonly settings: NonNullable<PaymentsConfig['esewa']>) {}

  get mode() {
    return this.settings.mode;
  }

  /** eSewa takes a signed form posted by the browser; nothing is sent from here. */
  start(input: StartInput): Promise<Started> {
    const total = rupees(input.amount);
    const { productCode, secretKey } = this.settings;
    return Promise.resolve({
      providerRef: input.attemptId,
      redirect: {
        type: 'form',
        url: ESEWA[this.mode].form,
        fields: {
          amount: total,
          tax_amount: '0',
          product_service_charge: '0',
          product_delivery_charge: '0',
          total_amount: total,
          transaction_uuid: input.attemptId,
          product_code: productCode,
          success_url: input.returnUrl,
          failure_url: input.returnUrl,
          signed_field_names: 'total_amount,transaction_uuid,product_code',
          signature: esewaSignature(secretKey, [
            ['total_amount', total],
            ['transaction_uuid', input.attemptId],
            ['product_code', productCode],
          ]),
        },
      },
      // A session lasts 5 minutes from login; this leaves room to sign in.
      expiresAt: new Date(Date.now() + 10 * 60_000),
    });
  }

  async check({ providerRef, amount }: { providerRef: string; amount: number }) {
    try {
      const url = new URL(ESEWA[this.mode].status);
      url.searchParams.set('product_code', this.settings.productCode);
      url.searchParams.set('total_amount', rupees(amount));
      url.searchParams.set('transaction_uuid', providerRef);
      const { status: http, body } = await call(url.toString(), { method: 'GET' });
      const reply = record(body);
      const status = text(reply.status);
      if (
        http !== 200 ||
        !status ||
        reply.transaction_uuid !== providerRef ||
        reply.product_code !== this.settings.productCode
      ) {
        return UNKNOWN;
      }
      const reported = Number(String(reply.total_amount).replaceAll(',', ''));
      const outcomes: Record<string, CheckOutcome> = {
        COMPLETE: 'paid',
        NOT_FOUND: 'unpaid',
        CANCELED: 'failed',
        FULL_REFUND: 'refunded',
        PARTIAL_REFUND: 'refunded',
      };
      return {
        // PENDING, AMBIGUOUS and anything new: undecided.
        outcome: outcomes[status] ?? 'held',
        status,
        amount: Number.isFinite(reported) ? Math.round(reported * 100) : null,
        transactionId: text(reply.ref_id),
      } satisfies CheckResult;
    } catch {
      return UNKNOWN;
    }
  }
}

/** The providers this server has credentials for. */
@Injectable()
export class PaymentProviders {
  private readonly providers = new Map<OnlinePaymentMethod, PaymentProvider>();
  readonly holdMinutes: number;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    const { khalti, esewa, holdMinutes = 60 } = config.payments ?? {};
    this.holdMinutes = holdMinutes;
    if (khalti) this.providers.set('khalti', new Khalti(khalti));
    if (esewa) this.providers.set('esewa', new Esewa(esewa));
  }

  get(method: string): PaymentProvider | undefined {
    return this.providers.get(method as OnlinePaymentMethod);
  }

  /**
   * The providers to offer for an order of this amount: switched on by the merchant, configured
   * on the server, and able to take it. Both take Nepalese rupees only.
   */
  async offered(tx: TenantTx, amount: number, currency: string): Promise<OnlinePaymentMethod[]> {
    if (currency !== 'NPR') return [];
    const [settings] = await tx
      .select({ enabled: tenantSettings.onlinePaymentMethods })
      .from(tenantSettings);
    return [...this.providers.values()]
      .filter((p) => settings?.enabled.includes(p.id) && amount >= p.minAmount)
      .map((p) => p.id);
  }

  /** Whether the shopper may still pay this order online. */
  canPay(
    order: { status: string; createdAt: Date },
    payment: { method: string; status: string },
  ): boolean {
    return (
      this.get(payment.method) !== undefined &&
      order.status === 'pending' &&
      payment.status === 'pending' &&
      order.createdAt.getTime() > Date.now() - this.holdMinutes * 60_000
    );
  }
}
