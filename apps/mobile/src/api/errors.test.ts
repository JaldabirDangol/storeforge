import { apiErrorFromResponse, isNetworkError, networkError, parseRetryAfter } from './errors';

describe('apiErrorFromResponse', () => {
  it('reads every RFC 9457 field', () => {
    const response = new Response(null, { status: 422, headers: { 'Retry-After': '10' } });
    const error = apiErrorFromResponse(response, {
      type: 'https://docs.example.com/errors/validation',
      title: 'Validation failed',
      status: 422,
      code: 'VALIDATION_FAILED',
      detail: 'Check the fields',
      errors: [{ path: 'items[0].quantity', code: 'too_big' }, { nope: true }],
      requestId: 'req-1',
    });
    expect(error.status).toBe(422);
    expect(error.code).toBe('VALIDATION_FAILED');
    expect(error.title).toBe('Validation failed');
    expect(error.detail).toBe('Check the fields');
    expect(error.type).toBe('https://docs.example.com/errors/validation');
    expect(error.errors).toEqual([{ path: 'items[0].quantity', code: 'too_big' }]);
    expect(error.requestId).toBe('req-1');
    expect(error.retryAfter).toBe(10);
    expect(error.message).toBe('Check the fields');
  });

  it('falls back when the body is not a problem', () => {
    const response = new Response(null, {
      status: 502,
      statusText: 'Bad Gateway',
      headers: { 'X-Request-Id': 'edge-1' },
    });
    const error = apiErrorFromResponse(response, '<html>');
    expect(error.code).toBe('HTTP_502');
    expect(error.title).toBe('Bad Gateway');
    expect(error.requestId).toBe('edge-1');
    expect(error.isServerError).toBe(true);
  });
});

describe('parseRetryAfter', () => {
  it('reads seconds and HTTP dates', () => {
    expect(parseRetryAfter('5')).toBe(5);
    expect(parseRetryAfter(null)).toBeNull();
    expect(parseRetryAfter('soon')).toBeNull();
    const now = Date.parse('2026-12-21T10:00:00Z');
    expect(parseRetryAfter('Mon, 21 Dec 2026 10:00:30 GMT', now)).toBe(30);
  });
});

describe('isNetworkError', () => {
  it('knows network failures', () => {
    expect(isNetworkError(new TypeError('Network request failed'))).toBe(true);
    expect(isNetworkError(networkError(new Error('x')))).toBe(true);
    expect(isNetworkError(apiErrorFromResponse(new Response(null, { status: 500 }), {}))).toBe(
      false,
    );
    expect(isNetworkError(new Error('other'))).toBe(false);
  });
});
