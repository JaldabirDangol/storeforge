/** Whether shoppers can ask for returns, and for how many days after delivery. */
import { Button, Checkbox, Input, useToast } from '@storeforge/ui';
import { useState, type FormEvent } from 'react';
import { toResult } from '../catalog/api';
import { returnsClient } from './client';

export function PolicyForm({
  initial,
  canChange,
}: {
  initial: { enabled: boolean; windowDays: number };
  canChange: boolean;
}) {
  const toast = useToast();
  const [enabled, setEnabled] = useState(initial.enabled);
  const [days, setDays] = useState(String(initial.windowDays));
  const [saving, setSaving] = useState(false);

  async function save(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    const r = await toResult(() =>
      returnsClient().PUT('/api/v1/admin/returns/policy', {
        body: { enabled, windowDays: Number(days) },
      }),
    );
    setSaving(false);
    toast.show(
      r.ok
        ? { tone: 'success', title: 'Return settings saved' }
        : { tone: 'error', title: r.message },
    );
  }

  return (
    <form onSubmit={(e) => void save(e)} className="mb-4 flex flex-wrap items-end gap-3">
      <Checkbox
        label="Accept return requests"
        checked={enabled}
        disabled={!canChange}
        onChange={(e) => setEnabled(e.target.checked)}
      />
      <Input
        label="Days after delivery"
        type="number"
        min={1}
        max={365}
        required
        value={days}
        disabled={!canChange}
        onChange={(e) => setDays(e.target.value)}
      />
      {canChange ? (
        <Button type="submit" loading={saving}>
          Save
        </Button>
      ) : null}
    </form>
  );
}
