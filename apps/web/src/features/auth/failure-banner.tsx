import { Banner } from '@storeforge/ui';
import type { AuthFailure } from '../../server/auth-response';
import { authErrorMessage } from './messages';

export function FailureBanner({ failure, title }: { failure: AuthFailure | null; title?: string }) {
  if (!failure) return null;
  return (
    <Banner
      tone="danger"
      live
      title={title ?? authErrorMessage(failure)}
      requestId={failure.requestId}
    >
      {title ? authErrorMessage(failure) : undefined}
    </Banner>
  );
}
