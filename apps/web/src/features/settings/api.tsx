/** Browser client for the store settings, theme, logo and delivery zone endpoints. */
import { createApiClient, type ApiClient, type components } from '@storeforge/api-client';
import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { fileForm, toResult, type ApiResult, type StaffMe } from '../catalog/api';

type Schemas = components['schemas'];
export type StoreSettings = Schemas['StoreSettings'];
export type StoreSettingsUpdate = Schemas['StoreSettingsUpdate'];
export type StoreTheme = Schemas['StoreTheme'];
export type StoreThemeUpdate = Schemas['StoreThemeUpdate'];
export type Homepage = Schemas['Homepage'];
export type HomepageUpdate = Schemas['HomepageUpdate'];
export type Menu = Schemas['Menu'];
export type Appearance = Schemas['Appearance'];
export type ShippingZone = Schemas['ShippingZone'];
export type ShippingZoneCreate = Schemas['ShippingZoneCreate'];
export type ShippingZoneUpdate = Schemas['ShippingZoneUpdate'];

export interface SettingsApi {
  me(): Promise<ApiResult<StaffMe>>;
  getSettings(): Promise<ApiResult<StoreSettings>>;
  updateSettings(body: StoreSettingsUpdate, etag: string): Promise<ApiResult<StoreSettings>>;
  getTheme(): Promise<ApiResult<StoreTheme>>;
  updateTheme(body: StoreThemeUpdate, etag: string): Promise<ApiResult<StoreTheme>>;
  uploadLogo(file: File, etag: string): Promise<ApiResult<StoreTheme>>;
  getHomepage(): Promise<ApiResult<Homepage>>;
  saveHomepage(body: HomepageUpdate, etag: string): Promise<ApiResult<Homepage>>;
  getMenu(): Promise<ApiResult<Menu>>;
  saveMenu(body: Menu, etag: string): Promise<ApiResult<Menu>>;
  getAppearance(): Promise<ApiResult<Appearance>>;
  saveAppearance(body: Appearance, etag: string): Promise<ApiResult<Appearance>>;
  listZones(): Promise<ApiResult<{ items: ShippingZone[] }>>;
  createZone(body: ShippingZoneCreate): Promise<ApiResult<ShippingZone>>;
  updateZone(id: string, body: ShippingZoneUpdate): Promise<ApiResult<ShippingZone>>;
  deleteZone(id: string): Promise<ApiResult<null>>;
}

export function createSettingsApi(client: ApiClient): SettingsApi {
  const ifMatch = (etag: string) => ({ 'If-Match': etag });
  return {
    me: () => toResult(() => client.GET('/api/v1/admin/me')) as Promise<ApiResult<StaffMe>>,
    getSettings: () => toResult(() => client.GET('/api/v1/admin/settings')),
    updateSettings: (body, etag) =>
      toResult(() =>
        client.PATCH('/api/v1/admin/settings', { params: { header: ifMatch(etag) }, body }),
      ),
    getTheme: () => toResult(() => client.GET('/api/v1/admin/settings/theme')),
    updateTheme: (body, etag) =>
      toResult(() =>
        client.PATCH('/api/v1/admin/settings/theme', { params: { header: ifMatch(etag) }, body }),
      ),
    uploadLogo: (file, etag) =>
      toResult(() =>
        client.POST('/api/v1/admin/settings/theme/logo', {
          params: { header: ifMatch(etag) },
          body: { file: '' },
          bodySerializer: fileForm(file),
        }),
      ),
    getHomepage: () => toResult(() => client.GET('/api/v1/admin/settings/homepage')),
    saveHomepage: (body, etag) =>
      toResult(() =>
        client.PUT('/api/v1/admin/settings/homepage', { params: { header: ifMatch(etag) }, body }),
      ),
    getMenu: () => toResult(() => client.GET('/api/v1/admin/settings/menu')),
    saveMenu: (body, etag) =>
      toResult(() =>
        client.PUT('/api/v1/admin/settings/menu', { params: { header: ifMatch(etag) }, body }),
      ),
    getAppearance: () => toResult(() => client.GET('/api/v1/admin/settings/appearance')),
    saveAppearance: (body, etag) =>
      toResult(() =>
        client.PUT('/api/v1/admin/settings/appearance', {
          params: { header: ifMatch(etag) },
          body,
        }),
      ),
    listZones: () => toResult(() => client.GET('/api/v1/admin/shipping-zones')),
    createZone: (body) => toResult(() => client.POST('/api/v1/admin/shipping-zones', { body })),
    updateZone: (id, body) =>
      toResult(() =>
        client.PATCH('/api/v1/admin/shipping-zones/{id}', { params: { path: { id } }, body }),
      ),
    deleteZone: async (id) => {
      const result = await toResult(() =>
        client.DELETE('/api/v1/admin/shipping-zones/{id}', { params: { path: { id } } }),
      );
      return result.ok ? { ok: true, data: null, etag: null } : result;
    },
  };
}

const SettingsApiContext = createContext<SettingsApi | null>(null);

/** Lets tests hand the screen a fake API. */
export function SettingsApiProvider({ api, children }: { api: SettingsApi; children: ReactNode }) {
  return <SettingsApiContext.Provider value={api}>{children}</SettingsApiContext.Provider>;
}

export function useSettingsApi(): SettingsApi {
  const injected = useContext(SettingsApiContext);
  return useMemo(
    () =>
      injected ??
      createSettingsApi(
        createApiClient({
          baseUrl: globalThis.window?.location.origin ?? '',
          fetch: (request) => globalThis.fetch(request),
        }),
      ),
    [injected],
  );
}
