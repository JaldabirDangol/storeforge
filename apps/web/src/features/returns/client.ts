/** Browser-side client for `/api/v1/admin/returns`, through the typed api-client. */
import { createApiClient, type components } from '@storeforge/api-client';

export type AdminReturn = components['schemas']['AdminReturn'];

export const returnsClient = () =>
  createApiClient({
    baseUrl: globalThis.window?.location.origin ?? '',
    fetch: (request) => globalThis.fetch(request),
  });

export const RETURN_STATUS: Record<AdminReturn['status'], string> = {
  requested: 'Requested',
  approved: 'Approved',
  rejected: 'Declined',
  cancelled: 'Cancelled',
  received: 'Received',
  completed: 'Finished',
};

export const RETURN_REASON: Record<AdminReturn['reason'], string> = {
  damaged: 'Damaged or faulty',
  wrong_item: 'Wrong item',
  not_as_described: 'Not as described',
  changed_mind: 'Changed their mind',
  other: 'Something else',
};
