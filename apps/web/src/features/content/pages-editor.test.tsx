import { ToastProvider } from '@storeforge/ui';
import { cleanup, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PagesApiContext, type PagesApi } from './api';
import { PagesEditor } from './pages-editor';

afterEach(cleanup);

describe('PagesEditor', () => {
  it('does not send a template to be published until its marker is gone', async () => {
    const page = {
      slug: 'privacy' as const,
      title: 'Privacy policy',
      body: '[REVIEW BEFORE PUBLISHING: check this.]\n\nText',
      published: false,
      template: true,
      updatedAt: null,
    };
    const savePage = vi.fn<PagesApi['savePage']>(async (_slug, body) => ({
      ok: true,
      data: { ...page, ...body, template: false },
      etag: '"1"',
    }));
    const api: PagesApi = {
      me: async () => ({
        ok: true,
        data: { permissions: ['settings:manage'] } as never,
        etag: null,
      }),
      getPage: async () => ({ ok: true, data: page, etag: '"0"' }),
      savePage,
    };
    render(
      <ToastProvider>
        <PagesApiContext.Provider value={api}>
          <PagesEditor />
        </PagesApiContext.Provider>
      </ToastProvider>,
    );
    const text = await screen.findByRole('textbox', { name: /Text/ });
    await userEvent.click(screen.getByRole('checkbox', { name: 'Show this page in the shop' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save page' }));
    expect(savePage).not.toHaveBeenCalled();

    await userEvent.clear(text);
    await userEvent.type(text, 'Our own words.');
    await userEvent.click(screen.getByRole('button', { name: 'Save page' }));
    expect(savePage).toHaveBeenCalledWith(
      'privacy',
      { title: 'Privacy policy', body: 'Our own words.', published: true },
      '"0"',
    );
  });
});
