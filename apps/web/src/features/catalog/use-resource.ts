import { useCallback, useEffect, useRef, useState } from 'react';
import type { ApiFailure, ApiResult } from './api';

export type ResourceState<T> =
  | { status: 'loading' }
  | { status: 'ready'; data: T; etag: string | null }
  | { status: 'error'; error: ApiFailure };

/**
 * Runs `load` in the browser when `key` changes and tracks loading, ready and error. A slower,
 * older request never overwrites a newer one. `reload` runs the same load again (the previous
 * data stays visible, flagged as `refreshing`).
 */
export function useResource<T>(load: () => Promise<ApiResult<T>>, key: string) {
  const [state, setState] = useState<ResourceState<T>>({ status: 'loading' });
  const [refreshing, setRefreshing] = useState(false);
  const loadRef = useRef(load);
  loadRef.current = load;
  const latest = useRef(0);

  const run = useCallback(async (initial: boolean) => {
    const id = ++latest.current;
    if (initial) setState({ status: 'loading' });
    else setRefreshing(true);
    const result = await loadRef.current();
    if (id !== latest.current) return;
    setRefreshing(false);
    setState(
      result.ok
        ? { status: 'ready', data: result.data, etag: result.etag }
        : { status: 'error', error: result },
    );
  }, []);

  useEffect(() => {
    void run(true);
    return () => {
      latest.current += 1;
    };
  }, [key, run]);

  const reload = useCallback(() => run(false), [run]);
  const replace = useCallback((data: T, etag: string | null) => {
    setState({ status: 'ready', data, etag });
  }, []);
  return { state, refreshing, reload, retry: () => run(true), replace };
}
