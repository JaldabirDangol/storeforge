import { createFileRoute } from '@tanstack/react-router';
import { SupportListPage } from '../../../../features/account/support-list-page';

export const Route = createFileRoute('/(store)/_store/account/support')({
  head: () => ({
    meta: [{ title: 'Your messages' }, { name: 'robots', content: 'noindex' }],
  }),
  component: SupportListPage,
});
