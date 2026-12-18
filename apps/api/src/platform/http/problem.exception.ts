import { HttpException } from '@nestjs/common';
import type { ProblemFieldError } from '@storeforge/contracts';

export interface ProblemInit {
  status: number;
  /** Stable UPPER_SNAKE_CASE code clients can branch on. */
  code: string;
  /** Short summary; defaults to the HTTP status phrase. */
  title?: string;
  /** Explanation of this occurrence. Shown to clients: never put internals here. */
  detail?: string;
  errors?: ProblemFieldError[];
  /** Problem type URI; defaults to `about:blank`. */
  type?: string;
}

/**
 * An error that becomes an RFC 9457 problem response with the given code.
 * Everything in it is sent to the client.
 */
export class ProblemException extends HttpException {
  readonly problem: ProblemInit;

  constructor(problem: ProblemInit) {
    super(problem.detail ?? problem.title ?? problem.code, problem.status);
    this.problem = problem;
  }
}
