import { quoteOf, NPR } from './testing';
import {
  EMPTY_FORM,
  buildCheckoutRequest,
  buildQuoteRequest,
  checkForm,
  currentStep,
  discountReason,
  effectiveMethod,
  fieldErrorsFromApi,
} from './form';

const filled = {
  ...EMPTY_FORM,
  email: ' sita@example.com ',
  name: ' Sita Sharma ',
  phone: '9812345678',
  province: 'Bagmati',
  district: ' Kathmandu ',
  municipality: 'Kathmandu Metropolitan City',
  street: 'Ward 4, Baluwatar',
};

describe('buildQuoteRequest', () => {
  it('sends the province and district only once both are known', () => {
    expect(
      buildQuoteRequest({ province: '', district: 'Kathmandu', rateId: null, discountCode: '' }),
    ).toEqual({});
    expect(
      buildQuoteRequest({ province: 'Bagmati', district: ' ', rateId: null, discountCode: '' }),
    ).toEqual({});
    expect(
      buildQuoteRequest({
        province: 'Bagmati',
        district: ' Lalitpur ',
        rateId: null,
        discountCode: '',
      }),
    ).toEqual({ province: 'Bagmati', district: 'Lalitpur' });
  });

  it('adds the chosen rate and the trimmed code, and never a made-up province', () => {
    expect(
      buildQuoteRequest({
        province: 'Bagmati',
        district: 'Lalitpur',
        rateId: 'r1',
        discountCode: ' SAVE ',
      }),
    ).toEqual({ province: 'Bagmati', district: 'Lalitpur', rateId: 'r1', discountCode: 'SAVE' });
    expect(
      buildQuoteRequest({ province: 'Atlantis', district: 'X', rateId: null, discountCode: '' }),
    ).toEqual({});
  });
});

describe('buildCheckoutRequest', () => {
  it('sends the trimmed address, the rate, the method and the quote total as expectedTotal', () => {
    const quote = quoteOf({ total: NPR(255_000) });
    expect(buildCheckoutRequest(filled, quote, 'r1', 'cod')).toEqual({
      email: 'sita@example.com',
      name: 'Sita Sharma',
      phone: '9812345678',
      province: 'Bagmati',
      district: 'Kathmandu',
      municipality: 'Kathmandu Metropolitan City',
      street: 'Ward 4, Baluwatar',
      rateId: 'r1',
      paymentMethod: 'cod',
      expectedTotal: 255_000,
    });
  });

  it("uses the account's email, the applied code and a landmark when there is one", () => {
    const quote = quoteOf({
      accountEmail: 'account@example.com',
      signedIn: true,
      discount: { code: 'SAVE10', amount: NPR(24_000) },
    });
    const body = buildCheckoutRequest(
      { ...filled, landmark: ' Near the school ' },
      quote,
      'r1',
      'khalti',
    );
    expect(body).toMatchObject({
      email: 'account@example.com',
      discountCode: 'SAVE10',
      landmark: 'Near the school',
      paymentMethod: 'khalti',
    });
  });
});

describe('form checks', () => {
  it('marks what is missing, and the email only when the form asks for it', () => {
    expect(checkForm(EMPTY_FORM, true)).toEqual({
      email: expect.any(String),
      name: expect.any(String),
      phone: expect.any(String),
      province: expect.any(String),
      district: expect.any(String),
      municipality: expect.any(String),
      street: expect.any(String),
    });
    expect(checkForm(EMPTY_FORM, false).email).toBeUndefined();
    expect(checkForm(filled, true)).toEqual({});
    expect(checkForm({ ...filled, email: 'nope', phone: 'abc' }, true)).toEqual({
      email: expect.stringContaining('valid email'),
      phone: expect.stringContaining('digits'),
    });
  });

  it('turns the API field errors into messages by path', () => {
    expect(
      fieldErrorsFromApi([
        { path: 'phone', code: 'invalid_format' },
        { path: 'name', code: 'too_small' },
        { path: 'rateId', code: 'delivery_unavailable' },
        { path: 'discountCode', code: 'expired' },
      ]),
    ).toEqual({
      phone: expect.stringContaining('digits'),
      name: expect.stringContaining('full name'),
      rateId: expect.any(String),
    });
  });

  it('picks an offered method, says why a code was refused, and tracks the step', () => {
    expect(effectiveMethod(quoteOf({ paymentMethods: ['khalti'] }), 'cod')).toBe('khalti');
    expect(effectiveMethod(quoteOf({ paymentMethods: ['cod', 'khalti'] }), 'khalti')).toBe(
      'khalti',
    );
    expect(discountReason('expired')).toBe('That code has expired.');
    expect(discountReason('something_new')).toBe('That code cannot be used.');
    expect(currentStep(EMPTY_FORM, true, null, null)).toBe(0);
    expect(currentStep({ ...filled, street: '' }, true, null, 'cod')).toBe(1);
    expect(currentStep(filled, true, null, 'cod')).toBe(2);
    expect(currentStep(filled, true, 'r1', 'cod')).toBe(4);
  });
});
