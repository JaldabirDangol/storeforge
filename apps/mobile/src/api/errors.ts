/**
 * Errors from /api/v1 are RFC 9457 problem details (docs/api/conventions.md, "Errors"). Every
 * failed call becomes one `ApiError`, so screens branch on `code` and `status`, never on text.
 */

export interface ProblemFieldError {
  /** Where in the request body, e.g. `items[0].quantity`. */
  path: string;
  /** Zod or domain code, e.g. `too_big`, `unknown_code`. */
  code: string;
}

export type ApiErrorKind =
  /** The server answered with an error status. */
  | 'http'
  /** No answer: offline, DNS, TLS, timeout or the connection dropped. */
  | 'network';

export interface ApiErrorInit {
  kind: ApiErrorKind;
  status: number;
  code: string;
  title: string;
  detail?: string | undefined;
  type?: string | undefined;
  errors?: ProblemFieldError[] | undefined;
  requestId?: string | undefined;
  retryAfter?: number | null | undefined;
  cause?: unknown;
}

export class ApiError extends Error {
  readonly kind: ApiErrorKind;
  /** HTTP status; 0 for a network error. */
  readonly status: number;
  /** Stable machine code, e.g. `INSUFFICIENT_STOCK`, `NETWORK_ERROR`. */
  readonly code: string;
  readonly title: string;
  readonly detail: string | undefined;
  readonly type: string | undefined;
  readonly errors: ProblemFieldError[];
  /** Ties the error to the server's log line; show it in "contact us" screens. */
  readonly requestId: string | undefined;
  /** Seconds from `Retry-After` (429, 409 in progress), or null. */
  readonly retryAfter: number | null;

  constructor(init: ApiErrorInit) {
    super(init.detail || init.title, init.cause === undefined ? undefined : { cause: init.cause });
    this.name = 'ApiError';
    this.kind = init.kind;
    this.status = init.status;
    this.code = init.code;
    this.title = init.title;
    this.detail = init.detail;
    this.type = init.type;
    this.errors = init.errors ?? [];
    this.requestId = init.requestId;
    this.retryAfter = init.retryAfter ?? null;
  }

  get isNetwork(): boolean {
    return this.kind === 'network';
  }
  get isUnauthorized(): boolean {
    return this.status === 401;
  }
  get isNotFound(): boolean {
    return this.status === 404;
  }
  get isRateLimited(): boolean {
    return this.status === 429;
  }
  /** 4xx: retrying the same request will not help (except 408 and 429). */
  get isClientError(): boolean {
    return this.status >= 400 && this.status < 500;
  }
  get isServerError(): boolean {
    return this.status >= 500;
  }

  /** The field error at `path`, for showing next to a form field. */
  fieldError(path: string): ProblemFieldError | undefined {
    return this.errors.find((e) => e.path === path);
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

/** React Native's fetch throws `TypeError: Network request failed`; others throw TypeError too. */
export function isNetworkError(error: unknown): boolean {
  if (isApiError(error)) return error.isNetwork;
  if (error instanceof TypeError) return true;
  return error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError');
}

/** Seconds from a `Retry-After` header: delta-seconds or an HTTP date. */
export function parseRetryAfter(value: string | null, now: number = Date.now()): number | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (/^\d+$/.test(trimmed)) return Number(trimmed);
  const date = Date.parse(trimmed);
  if (Number.isNaN(date)) return null;
  return Math.max(0, Math.ceil((date - now) / 1000));
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function asFieldErrors(value: unknown): ProblemFieldError[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item: unknown) => {
    if (!item || typeof item !== 'object') return [];
    const { path, code } = item as Record<string, unknown>;
    return typeof path === 'string' && typeof code === 'string' ? [{ path, code }] : [];
  });
}

/** Builds the error from a response and its parsed body (problem details or anything else). */
export function apiErrorFromResponse(response: Response, body: unknown): ApiError {
  const problem = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  return new ApiError({
    kind: 'http',
    status: response.status,
    code: asString(problem.code) ?? `HTTP_${response.status}`,
    title: asString(problem.title) ?? (response.statusText || 'Request failed'),
    detail: asString(problem.detail),
    type: asString(problem.type),
    errors: asFieldErrors(problem.errors),
    requestId: asString(problem.requestId) ?? response.headers.get('x-request-id') ?? undefined,
    retryAfter: parseRetryAfter(response.headers.get('retry-after')),
  });
}

export function networkError(cause: unknown): ApiError {
  return new ApiError({
    kind: 'network',
    status: 0,
    code: 'NETWORK_ERROR',
    title: 'No connection',
    detail: 'Check your internet connection and try again.',
    cause,
  });
}

/** What openapi-fetch resolves to for every call. */
export interface FetchResult<T> {
  data?: T;
  error?: unknown;
  response: Response;
}

/**
 * Awaits an openapi-fetch call and returns its data, or throws one `ApiError`.
 *
 * @example
 * const cart = await unwrap(api.GET('/api/v1/store/cart'));
 */
export async function unwrap<T>(call: Promise<FetchResult<T>>): Promise<T> {
  let result: FetchResult<T>;
  try {
    result = await call;
  } catch (error) {
    if (isApiError(error)) throw error;
    throw networkError(error);
  }
  if (!result.response.ok || result.error !== undefined) {
    throw apiErrorFromResponse(result.response, result.error);
  }
  // 204 No Content: openapi-fetch gives `{}` or undefined.
  return result.data as T;
}
