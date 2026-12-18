import { SetMetadata, applyDecorators } from '@nestjs/common';
import { ApiHeader, ApiResponse } from '@nestjs/swagger';
import {
  IDEMPOTENCY_KEY_HEADER,
  IDEMPOTENCY_KEY_MAX_LENGTH,
  IDEMPOTENT_REPLAYED_HEADER,
} from '@storeforge/contracts';

export const IDEMPOTENT_METADATA = 'storeforge:idempotent';

/**
 * Requires an `Idempotency-Key` header on the route and makes repeats safe (API conventions,
 * "Safety and stability"). Use it on `POST /store/checkout`, payment and refund endpoints.
 * The route must run with a tenant set (`setRequestTenant`): keys are stored per tenant.
 *
 * - Missing or malformed key: 400 `IDEMPOTENCY_KEY_REQUIRED` / `IDEMPOTENCY_KEY_INVALID`.
 * - Repeat of a completed request: the stored status and body, with `Idempotent-Replayed: true`.
 * - Same key, different method, path or body: 422 `IDEMPOTENCY_KEY_REUSED`.
 * - Same key while the first request still runs: 409 `IDEMPOTENCY_KEY_IN_PROGRESS`.
 */
export function Idempotent(): MethodDecorator & ClassDecorator {
  return applyDecorators(
    SetMetadata(IDEMPOTENT_METADATA, true),
    ApiHeader({
      name: IDEMPOTENCY_KEY_HEADER,
      required: true,
      description: `Unique key for this operation (a UUID is recommended), at most ${IDEMPOTENCY_KEY_MAX_LENGTH} visible ASCII characters. Repeats within 24 hours return the stored response with \`${IDEMPOTENT_REPLAYED_HEADER}: true\`.`,
      schema: { type: 'string', minLength: 1, maxLength: IDEMPOTENCY_KEY_MAX_LENGTH },
    }),
    ApiResponse({ status: 409, description: 'A request with this Idempotency-Key is in progress' }),
    ApiResponse({
      status: 422,
      description: 'Validation failed, or the Idempotency-Key was used for a different request',
    }),
  );
}
