import { Banner, Button, PageHeader, Skeleton } from '@storeforge/ui';
import type { ReactNode } from 'react';
import type { ApiResult } from '../catalog/api';
import { useResource } from '../catalog/use-resource';
import { PaymentProvidersSection } from '../payments/settings-section';
import { useSettingsApi, type SettingsApi } from './api';
import { AppearanceSection } from './appearance-section';
import { BrandingSection } from './branding-section';
import { StoreDetailsForm } from './details-form';
import { ZonesSection } from './zones-section';

/** Store settings. The api allows it to `settings:manage` only (owner and admin). */
export function SettingsPage() {
  const api = useSettingsApi();
  const me = useResource(() => api.me(), 'me');
  const header = (
    <PageHeader title="Settings" description="Business details, branding, payments and delivery." />
  );

  if (me.state.status === 'ready' && !me.state.data.permissions.includes('settings:manage')) {
    return (
      <>
        {header}
        <Banner tone="info" title="Settings are not available to your role">
          Only the store owner and admins can change the store settings.
        </Banner>
      </>
    );
  }
  return (
    <>
      {header}
      {me.state.status === 'ready' ? (
        <Sections />
      ) : me.state.status === 'error' ? (
        <Banner tone="danger" title="We could not load your account">
          {me.state.error.message} <Button onClick={me.retry}>Try again</Button>
        </Banner>
      ) : (
        <Skeleton className="h-40 w-full" />
      )}
    </>
  );
}

function Loaded<T>({
  load,
  name,
  children,
}: {
  load: () => Promise<ApiResult<T>>;
  name: string;
  children: (data: T, etag: string, resource: Resource<T>) => ReactNode;
}) {
  const resource = useResource(load, name);
  const { state, retry } = resource;
  if (state.status === 'loading') {
    return (
      <div role="status" aria-label={`Loading ${name}`}>
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }
  if (state.status === 'error') {
    return (
      <Banner
        tone="danger"
        title={`We could not load ${name}`}
        action={<Button onClick={retry}>Try again</Button>}
      >
        {state.error.message}
      </Banner>
    );
  }
  return <>{children(state.data, state.etag ?? '"0"', resource)}</>;
}

type Resource<T> = ReturnType<typeof useResource<T>>;

/**
 * Branding and theme are one record on the server with one version, so they load together and a
 * save of either hands the new ETag to both.
 */
async function loadLook(api: SettingsApi) {
  const [theme, appearance] = await Promise.all([api.getTheme(), api.getAppearance()]);
  if (!theme.ok) return theme;
  if (!appearance.ok) return appearance;
  // Should they differ, someone saved in between: keep the older one, so the next save is refused.
  const version = (etag: string | null) => Number(etag?.replace(/\D/g, '') ?? 0);
  return {
    ok: true as const,
    data: { theme: theme.data, appearance: appearance.data },
    etag: version(theme.etag) <= version(appearance.etag) ? theme.etag : appearance.etag,
  };
}

function Sections() {
  const api = useSettingsApi();
  return (
    <div className="flex max-w-180 flex-col gap-4">
      <Loaded load={() => api.getSettings()} name="store details">
        {(settings, etag, { replace, reload }) => (
          <StoreDetailsForm settings={settings} etag={etag} onSaved={replace} onReload={reload} />
        )}
      </Loaded>
      <PaymentProvidersSection />
      <Loaded load={() => loadLook(api)} name="branding and theme">
        {({ theme, appearance }, etag, { replace, reload }) => (
          <>
            <BrandingSection
              theme={theme}
              etag={etag}
              onSaved={(saved, next) => replace({ theme: saved, appearance }, next)}
              onReload={reload}
            />
            <AppearanceSection
              appearance={appearance}
              etag={etag}
              onSaved={(saved, next) => replace({ theme, appearance: saved }, next)}
              onReload={reload}
            />
          </>
        )}
      </Loaded>
      <Loaded
        load={async () => {
          // Rates are typed in the store's currency, which the settings hold.
          const [zones, settings] = await Promise.all([api.listZones(), api.getSettings()]);
          if (!zones.ok) return zones;
          if (!settings.ok) return settings;
          return {
            ok: true as const,
            data: { zones: zones.data.items, currency: settings.data.currency },
            etag: null,
          };
        }}
        name="delivery zones"
      >
        {({ zones, currency }, _etag, { reload }) => (
          <ZonesSection zones={zones} currency={currency} onChanged={reload} />
        )}
      </Loaded>
    </div>
  );
}
