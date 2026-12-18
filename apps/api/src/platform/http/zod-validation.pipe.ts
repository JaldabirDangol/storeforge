import type { ArgumentMetadata, PipeTransform } from '@nestjs/common';
import type { ProblemFieldError } from '@storeforge/contracts';
import { z } from 'zod';
import { ProblemException } from './problem.exception.js';

/** `['items', 0, 'quantity']` -> `items[0].quantity`. */
export function formatIssuePath(path: readonly PropertyKey[]): string {
  let out = '';
  for (const key of path) {
    if (typeof key === 'number') out += `[${key}]`;
    else out += out === '' ? String(key) : `.${String(key)}`;
  }
  return out;
}

export function validationProblem(error: z.ZodError): ProblemException {
  const errors: ProblemFieldError[] = error.issues.map((issue) => ({
    path: formatIssuePath(issue.path),
    code: issue.code,
  }));
  return new ProblemException({
    status: 400,
    code: 'VALIDATION_FAILED',
    title: 'Request validation failed',
    detail: 'One or more fields are invalid.',
    errors,
  });
}

/**
 * Validates route arguments against Zod schemas from `@storeforge/contracts`
 * and replaces them with the parsed value (defaults applied, unknown keys
 * stripped). Registered globally; it validates any argument declared as
 * `@Body({ schema: X })`, `@Query({ schema: X })` or `@Param('id', { schema: X })`,
 * which @nestjs/swagger also reads to document the route. It can also be used
 * per argument: `@Body(new ZodValidationPipe(X))`. Not injectable: construct it.
 */
export class ZodValidationPipe implements PipeTransform {
  constructor(private readonly schema?: z.ZodType) {}

  async transform(value: unknown, metadata: ArgumentMetadata): Promise<unknown> {
    const schema = this.schema ?? metadata.schema;
    if (!(schema instanceof z.ZodType)) {
      return value;
    }
    const result = await schema.safeParseAsync(value);
    if (!result.success) {
      throw validationProblem(result.error);
    }
    return result.data;
  }
}
