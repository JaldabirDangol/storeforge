import { isApiError, isNetworkError } from '../../api/errors';
import { EmptyState } from './EmptyState';

export interface ErrorStateProps {
  error: unknown;
  onRetry?: () => void;
  /** Overrides the default title for a server error. */
  title?: string;
}

/** Plain words for an error, network vs server, and the next step. Shared by every screen. */
export function describeError(error: unknown): { title: string; message: string } {
  if (isNetworkError(error)) {
    return {
      title: 'You are offline',
      message: 'Check your connection, then try again.',
    };
  }
  if (isApiError(error)) {
    if (error.isRateLimited) {
      const wait = error.retryAfter ? ` in ${error.retryAfter} seconds` : ' in a moment';
      return { title: 'Too many tries', message: `Please try again${wait}.` };
    }
    if (error.isNotFound) {
      return { title: 'Not found', message: 'It may have been removed or is no longer available.' };
    }
    if (error.isServerError) {
      return {
        title: 'Something went wrong on our side',
        message: 'This is not your fault. Please try again in a moment.',
      };
    }
    return { title: error.title, message: error.detail ?? 'Please try again.' };
  }
  return { title: 'Something went wrong', message: 'Please try again.' };
}

export function ErrorState({ error, onRetry, title }: ErrorStateProps) {
  const text = describeError(error);
  return (
    <EmptyState
      icon={isNetworkError(error) ? 'cloud-offline-outline' : 'alert-circle-outline'}
      title={title && !isNetworkError(error) ? title : text.title}
      message={text.message}
      action={onRetry ? { label: 'Try again', onPress: onRetry } : undefined}
    />
  );
}
