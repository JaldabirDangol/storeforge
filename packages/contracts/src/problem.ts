import { z } from 'zod';

/** Media type of every error response from the api (RFC 9457). */
export const PROBLEM_CONTENT_TYPE = 'application/problem+json';

/** One field-level problem, for example a failed validation rule. */
export const ProblemFieldError = z
  .object({
    /** Dotted path to the field, for example `items[0].quantity`. Empty for the whole body. */
    path: z.string(),
    /** Machine-readable rule that failed, for example `too_big` or `invalid_type`. */
    code: z.string(),
  })
  .meta({ id: 'ProblemFieldError' });
export type ProblemFieldError = z.infer<typeof ProblemFieldError>;

/**
 * RFC 9457 problem details, as used by every error response of `/api/v1`
 * (architecture proposal, section 5). Stack traces and SQL never appear here;
 * `requestId` ties the response to the server log line.
 */
export const ProblemDetails = z
  .object({
    /** URI that identifies the problem type, or `about:blank`. */
    type: z.string().min(1),
    /** Short human-readable summary that does not change between occurrences. */
    title: z.string().min(1),
    /** HTTP status code, repeated from the response. */
    status: z.number().int().min(400).max(599),
    /** Stable machine-readable code in UPPER_SNAKE_CASE, for example `INSUFFICIENT_STOCK`. */
    code: z.string().regex(/^[A-Z][A-Z0-9_]*$/),
    /** Human-readable explanation of this occurrence. */
    detail: z.string().optional(),
    /** Field-level problems, present on validation errors. */
    errors: z.array(ProblemFieldError).optional(),
    /** Request id, also sent back in the `X-Request-Id` response header. */
    requestId: z.string().min(1),
  })
  .meta({ id: 'ProblemDetails', description: 'RFC 9457 problem details' });
export type ProblemDetails = z.infer<typeof ProblemDetails>;
