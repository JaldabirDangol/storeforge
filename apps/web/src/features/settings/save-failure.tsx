import { Banner, Button } from '@storeforge/ui';
import type { ApiFailure } from '../catalog/api';

export interface Failure {
  message: string;
  stale: boolean;
}

export function failureOf(error: ApiFailure): Failure {
  const stale = error.status === 412;
  return {
    stale,
    message: stale
      ? 'These settings were changed somewhere else. Load the latest, then apply your change again.'
      : error.message + (error.requestId ? ` (reference ${error.requestId})` : ''),
  };
}

export function SaveFailure({ failure, onReload }: { failure: Failure; onReload: () => void }) {
  return (
    <Banner
      tone="danger"
      live
      title="That did not work"
      action={failure.stale ? <Button onClick={onReload}>Load the latest</Button> : undefined}
    >
      {failure.message}
    </Banner>
  );
}
