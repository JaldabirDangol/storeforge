import { z } from 'zod';

/** Body of a successful `/api/v1/health/live` or `/api/v1/health/ready` response. */
export const HealthStatus = z
  .object({
    status: z.literal('ok'),
    /** Per-dependency results, present on the readiness check. */
    checks: z.record(z.string(), z.literal('ok')).optional(),
  })
  .meta({ id: 'HealthStatus' });
export type HealthStatus = z.infer<typeof HealthStatus>;
