import type { ArgumentMetadata, PipeTransform } from '@nestjs/common';
import type { ProblemFieldError } from '@storeforge/contracts';
import { z } from 'zod';
import { containsNul } from './nul.js';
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
  return fieldsProblem(
    error.issues.map((issue) => ({ path: formatIssuePath(issue.path), code: issue.code })),
  );
}

function fieldsProblem(errors: ProblemFieldError[]): ProblemException {
  return new ProblemException({
    status: 422,
    code: 'VALIDATION_FAILED',
    title: 'Request validation failed',
    detail: 'One or more fields are invalid.',
    errors,
  });
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value) as unknown;
  return proto === Object.prototype || proto === null;
}

/**
 * Paths of keys present in `input` but missing from the parsed `output`: the fields a
 * stripping `z.object` dropped. Compared recursively through objects and arrays.
 */
export function unknownKeyPaths(
  input: unknown,
  output: unknown,
  path: PropertyKey[] = [],
): PropertyKey[][] {
  if (isPlainObject(input) && isPlainObject(output)) {
    return Object.keys(input).flatMap((key) =>
      Object.hasOwn(output, key)
        ? unknownKeyPaths(input[key], output[key], [...path, key])
        : [[...path, key]],
    );
  }
  if (Array.isArray(input) && Array.isArray(output) && input.length === output.length) {
    return input.flatMap((item, i) => unknownKeyPaths(item, output[i], [...path, i]));
  }
  return [];
}

/**
 * Validates route arguments against Zod schemas from `@storeforge/contracts`
 * and replaces them with the parsed value (defaults applied). Fails with 422
 * `VALIDATION_FAILED` listing each field, and also when the input has a field the
 * schema does not declare (`unrecognized_keys`, at any depth), so mass assignment of
 * `tenantId`, `role` or `status` is refused rather than silently dropped. A schema
 * that really accepts extra keys says so with `z.looseObject`. Request schemas must
 * not rename keys in a transform, or the renamed key reads as unknown. Registered globally; it validates any argument declared as
 * `@Body({ schema: X })`, `@Query({ schema: X })` or `@Param('id', { schema: X })`,
 * which @nestjs/swagger also reads to document the route. It can also be used
 * per argument: `@Body(new ZodValidationPipe(X))`. Not injectable: construct it.
 */
export class ZodValidationPipe implements PipeTransform {
  constructor(private readonly schema?: z.ZodType) {}

  async transform(value: unknown, metadata: ArgumentMetadata): Promise<unknown> {
    // Body, query and path values only: custom decorators hand over server-made objects.
    if (metadata.type !== 'custom' && containsNul(value)) {
      throw fieldsProblem([{ path: metadata.data ?? '', code: 'invalid_string' }]);
    }
    const schema = this.schema ?? metadata.schema;
    if (!(schema instanceof z.ZodType)) {
      return value;
    }
    const result = await schema.safeParseAsync(value);
    if (!result.success) {
      throw validationProblem(result.error);
    }
    const unknown = unknownKeyPaths(value, result.data);
    if (unknown.length > 0) {
      throw fieldsProblem(
        unknown.map((p) => ({ path: formatIssuePath(p), code: 'unrecognized_keys' })),
      );
    }
    return result.data;
  }
}
