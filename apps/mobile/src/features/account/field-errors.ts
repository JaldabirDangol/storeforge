/**
 * Field errors from a 422 VALIDATION_FAILED answer (`errors[]` with a body path and a Zod code),
 * turned into words next to each field. The API decides what is valid; this only explains it.
 */
import { isApiError } from '@/api';

export type FieldErrors<K extends string> = Partial<Record<K, string>>;

/** Words for a Zod code on a field called `label` (lower case, e.g. "district"). */
export function fieldMessage(code: string, label: string): string {
  switch (code) {
    case 'too_small':
      return `Enter the ${label}.`;
    case 'too_big':
      return `The ${label} is too long.`;
    case 'invalid_format':
    case 'invalid_string':
      return `Check the ${label}.`;
    case 'invalid_value':
    case 'invalid_enum_value':
      return `Choose a ${label} from the list.`;
    case 'invalid_type':
      return `Enter the ${label}.`;
    default:
      return `Check the ${label}.`;
  }
}

/** The API's field errors for the fields a form has, by field name. */
export function apiFieldErrors<K extends string>(
  error: unknown,
  labels: Record<K, string>,
): FieldErrors<K> {
  if (!isApiError(error) || error.errors.length === 0) return {};
  const out: FieldErrors<K> = {};
  for (const item of error.errors) {
    // `landmark` or `address.landmark`: the last segment names the field.
    const field = item.path.split('.').pop() as K | undefined;
    if (field && field in labels && !out[field])
      out[field] = fieldMessage(item.code, labels[field]);
  }
  return out;
}
