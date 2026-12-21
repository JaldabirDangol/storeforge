import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fail, fakeApi, ok, renderScreen } from '../catalog/test-utils';
import {
  SettingsApiProvider,
  type Appearance,
  type SettingsApi,
  type StoreSettings,
  type StoreTheme,
} from './api';
import { SettingsPage } from './settings-page';

afterEach(cleanup);

const settings: StoreSettings = {
  storeName: 'Himal',
  contactEmail: null,
  contactPhone: null,
  promoText: 'Old promo',
  returnsUrl: null,
  socialLinks: [],
  bankTransferInstructions: null,
  codEnabled: true,
  smsOrderUpdates: false,
  smsAvailable: false,
  gaMeasurementId: null,
  metaPixelId: null,
  currency: 'NPR',
  timezone: 'Asia/Kathmandu',
  locale: 'en',
  updatedAt: '2026-12-01T10:00:00.000Z',
};

const theme: StoreTheme = {
  logoRef: null,
  logoUrl: null,
  brandColor: null,
  headingFont: null,
  tokens: null,
  updatedAt: null,
};

const appearance: Appearance = {
  layout: 'standard',
  sections: 'plain',
  pageColor: null,
  highlightColor: null,
};

function settingsApi(over: Partial<SettingsApi> = {}, permissions = ['settings:manage']) {
  return {
    me: vi.fn(async () => ok({ role: 'owner', permissions, business: null } as const)),
    getSettings: vi.fn(async () => ok(settings, '"1"')),
    updateSettings: vi.fn(async () => ok({ ...settings, promoText: null }, '"2"')),
    getTheme: vi.fn(async () => ok(theme, '"0"')),
    updateTheme: vi.fn(async () => ok({ ...theme, brandColor: '#ffd400' }, '"1"')),
    uploadLogo: vi.fn(async () =>
      ok({ ...theme, logoRef: 'media/x', logoUrl: '/logo.webp' }, '"1"'),
    ),
    getAppearance: vi.fn(async () => ok(appearance, '"0"')),
    saveAppearance: vi.fn(async (body: Appearance) => ok(body, '"1"')),
    listZones: vi.fn(async () => ok({ items: [] })),
    createZone: vi.fn(async () => ok({ name: 'Valley' })),
    updateZone: vi.fn(),
    deleteZone: vi.fn(),
    ...over,
  } as unknown as SettingsApi & Record<keyof SettingsApi, ReturnType<typeof vi.fn>>;
}

const show = (api: SettingsApi) =>
  renderScreen(
    <SettingsApiProvider api={api}>
      <SettingsPage />
    </SettingsApiProvider>,
    fakeApi(),
  );

describe('store settings', () => {
  it('is closed to roles without settings:manage and loads nothing', async () => {
    const api = settingsApi({}, ['products:read']);
    show(api);
    expect(await screen.findByText('Settings are not available to your role')).toBeTruthy();
    expect(api.getSettings).not.toHaveBeenCalled();
  });

  it('sends only the changed fields with the ETag, clearing with null', async () => {
    const api = settingsApi();
    show(api);
    await userEvent.clear(await screen.findByLabelText('Promo line'));
    await userEvent.click(screen.getByRole('button', { name: 'Save store details' }));
    expect(api.updateSettings).toHaveBeenCalledWith({ promoText: null }, '"1"');
  });

  it('explains a stale save', async () => {
    show(
      settingsApi({
        updateSettings: vi.fn(async () => fail(412, 'PRECONDITION_FAILED')),
      }),
    );
    await userEvent.type(await screen.findByLabelText('Promo line'), '!');
    await userEvent.click(screen.getByRole('button', { name: 'Save store details' }));
    expect(await screen.findByRole('button', { name: 'Load the latest' })).toBeTruthy();
  });

  it('previews the colour in light and dark with its contrast before saving', async () => {
    const api = settingsApi();
    show(api);
    await userEvent.type(await screen.findByLabelText('Brand colour'), '#ffd400');
    for (const name of ['Light preview', 'Dark preview']) {
      const panel = screen.getByRole('group', { name });
      expect(within(panel).getByText(/contrast \d+\.\d\d:1, passes/)).toBeTruthy();
    }
    expect(api.updateTheme).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Save colour and font' }));
    expect(api.updateTheme).toHaveBeenCalledWith(
      { brandColor: '#ffd400', headingFont: 'inter' },
      '"0"',
    );
  });

  it('saves the theme with the ETag, lower-casing colours', async () => {
    const api = settingsApi();
    show(api);
    const user = userEvent.setup();
    await user.selectOptions(await screen.findByLabelText('Layout'), 'compact');
    await user.selectOptions(screen.getByLabelText('Home page sections'), 'banded');
    await user.type(screen.getByLabelText('Highlight colour'), '#FFD400');
    await user.click(screen.getByRole('button', { name: 'Save theme' }));
    expect(api.saveAppearance).toHaveBeenCalledWith(
      { layout: 'compact', sections: 'banded', pageColor: null, highlightColor: '#ffd400' },
      '"0"',
    );
  });

  it('warns about a page colour that hides the text, and still saves it', async () => {
    const api = settingsApi();
    show(api);
    const field = await screen.findByLabelText('Page colour');
    await userEvent.type(field, '#f4ede4');
    expect(screen.queryByText('Text would be hard to read')).toBeNull();
    await userEvent.clear(field);
    await userEvent.type(field, '#333333');
    expect(screen.getByText('Text would be hard to read')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Save theme' }));
    expect(api.saveAppearance).toHaveBeenCalledWith({ ...appearance, pageColor: '#333333' }, '"0"');
  });

  it('does not save a colour that is not one', async () => {
    const api = settingsApi();
    show(api);
    await userEvent.type(await screen.findByLabelText('Page colour'), 'red');
    await userEvent.click(screen.getByRole('button', { name: 'Save theme' }));
    expect(screen.getByText('Use a colour such as #f4ede4.')).toBeTruthy();
    expect(api.saveAppearance).not.toHaveBeenCalled();
  });

  it('hands the new ETag from either of branding and theme to the other', async () => {
    const api = settingsApi({
      saveAppearance: vi.fn(async (body: Appearance) => ok(body, '"1"')),
      updateTheme: vi.fn(async () => ok({ ...theme, brandColor: '#ffd400' }, '"2"')),
    });
    show(api);
    const user = userEvent.setup();
    await user.selectOptions(await screen.findByLabelText('Layout'), 'roomy');
    await user.click(screen.getByRole('button', { name: 'Save theme' }));
    await user.type(screen.getByLabelText('Brand colour'), '#ffd400');
    await user.click(screen.getByRole('button', { name: 'Save colour and font' }));
    expect(api.updateTheme).toHaveBeenCalledWith(expect.anything(), '"1"');
    await user.selectOptions(screen.getByLabelText('Layout'), 'compact');
    await user.click(screen.getByRole('button', { name: 'Save theme' }));
    expect(api.saveAppearance).toHaveBeenLastCalledWith(expect.anything(), '"2"');
  });

  it('uploads a logo and shows it', async () => {
    const api = settingsApi();
    show(api);
    const file = new File(['x'], 'logo.png');
    fireEvent.change(await screen.findByLabelText('Choose a logo file'), {
      target: { files: [file] },
    });
    await waitFor(() => expect(api.uploadLogo).toHaveBeenCalledWith(file, '"0"'));
    expect(await screen.findByRole('img', { name: 'Current logo' })).toBeTruthy();
  });

  it('creates a delivery zone with a rate in the store currency', async () => {
    const api = settingsApi();
    show(api);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Add a delivery zone' }));
    await user.type(screen.getByLabelText(/Zone name/), 'Valley');
    await user.type(screen.getByLabelText('Areas covered'), 'Kathmandu, Lalitpur');
    await user.type(screen.getByLabelText('Rate 1 price (NPR)'), '150');
    await user.click(screen.getByRole('button', { name: 'Save zone' }));
    expect(api.createZone).toHaveBeenCalledWith({
      name: 'Valley',
      regions: ['Kathmandu', 'Lalitpur'],
      active: true,
      rates: [
        { name: 'Standard delivery', amount: { amount: 15000, currency: 'NPR' }, active: true },
      ],
    });
  });
});
