/** On the product page: whether this product can be returned, for orders placed from now on. */
import { Checkbox, useToast } from '@storeforge/ui';
import { useState } from 'react';
import { toResult } from '../catalog/api';
import { useResource } from '../catalog/use-resource';
import { returnsClient } from './client';

export function ReturnEligibility({
  productId,
  canWrite,
}: {
  productId: string;
  canWrite: boolean;
}) {
  const toast = useToast();
  const [saving, setSaving] = useState(false);
  const params = { path: { productId } };
  const { state, replace } = useResource(
    () =>
      toResult(() => returnsClient().GET('/api/v1/admin/returns/products/{productId}', { params })),
    productId,
  );
  if (state.status !== 'ready') return null;

  async function change(returnable: boolean) {
    setSaving(true);
    const r = await toResult(() =>
      returnsClient().PUT('/api/v1/admin/returns/products/{productId}', {
        params,
        body: { returnable },
      }),
    );
    setSaving(false);
    if (r.ok) replace(r.data, null);
    else toast.show({ tone: 'error', title: r.message });
  }

  return (
    <Checkbox
      label="Customers can return this product"
      helper="Applies to orders placed from now on."
      checked={state.data.returnable}
      disabled={!canWrite || saving}
      onChange={(e) => void change(e.target.checked)}
    />
  );
}
