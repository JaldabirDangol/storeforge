import type { Permission } from '@storeforge/contracts';
import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { browserCatalogApi, type CatalogApi } from './api';
import { DEFAULT_CURRENCY } from './money-input';
import { useResource } from './use-resource';

const CatalogApiContext = createContext<CatalogApi | null>(null);

/** Lets tests hand the screens a fake API. In the app the browser client is used. */
export function CatalogApiProvider({ api, children }: { api?: CatalogApi; children: ReactNode }) {
  return <CatalogApiContext.Provider value={api ?? null}>{children}</CatalogApiContext.Provider>;
}

export function useCatalogApi(): CatalogApi {
  const injected = useContext(CatalogApiContext);
  return useMemo(() => injected ?? browserCatalogApi(), [injected]);
}

export interface CatalogAccess {
  status: 'loading' | 'ready' | 'error';
  canRead: boolean;
  canWrite: boolean;
  /** The store's currency; NPR until it is known. */
  currency: string;
  retry: () => void;
}

/**
 * What the signed-in role may do with products and categories. The API enforces it on every call;
 * this only decides which controls to show. Until it is known nothing editable is shown.
 */
export function useCatalogAccess(): CatalogAccess {
  const api = useCatalogApi();
  const { state, retry } = useResource(() => api.me(), 'me');
  if (state.status !== 'ready') {
    return {
      status: state.status,
      canRead: false,
      canWrite: false,
      currency: DEFAULT_CURRENCY,
      retry,
    };
  }
  const has = (permission: Permission) => state.data.permissions.includes(permission);
  return {
    status: 'ready',
    canRead: has('products:read'),
    canWrite: has('products:write'),
    currency: state.data.business?.currency ?? DEFAULT_CURRENCY,
    retry,
  };
}
