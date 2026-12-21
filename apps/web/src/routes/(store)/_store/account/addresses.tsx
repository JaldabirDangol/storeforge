import { createFileRoute } from '@tanstack/react-router';
import { AddressesPage } from '../../../../features/account/addresses-page';

export const Route = createFileRoute('/(store)/_store/account/addresses')({
  head: () => ({
    meta: [{ title: 'Your addresses' }, { name: 'robots', content: 'noindex' }],
  }),
  component: AddressesPage,
});
