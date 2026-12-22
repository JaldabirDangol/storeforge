import { ApiError, networkError } from '../api/errors';
import { retryDelay, shouldRetry } from './query-client';

const http = (status: number, retryAfter: number | null = null) =>
  new ApiError({ kind: 'http', status, code: 'X', title: 'x', retryAfter });

describe('shouldRetry', () => {
  it('never retries a 4xx answer except 408 and 429', () => {
    expect(shouldRetry(0, http(400))).toBe(false);
    expect(shouldRetry(0, http(404))).toBe(false);
    expect(shouldRetry(0, http(409))).toBe(false);
    expect(shouldRetry(0, http(422))).toBe(false);
    expect(shouldRetry(0, http(429))).toBe(true);
    expect(shouldRetry(0, http(408))).toBe(true);
  });

  it('retries network errors and 5xx twice', () => {
    expect(shouldRetry(0, networkError(new TypeError('x')))).toBe(true);
    expect(shouldRetry(1, http(503))).toBe(true);
    expect(shouldRetry(2, http(503))).toBe(false);
  });

  it('waits for Retry-After', () => {
    expect(retryDelay(0, http(429, 4))).toBe(4000);
    expect(retryDelay(1, http(500))).toBe(2000);
  });
});
