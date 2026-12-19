import { createFileRoute } from '@tanstack/react-router';
import { ProfilePage } from '../../../../features/account/profile-page';

export const Route = createFileRoute('/(store)/_store/account/profile')({
  head: () => ({
    meta: [{ title: 'Your details' }, { name: 'robots', content: 'noindex' }],
  }),
  component: ProfilePage,
});
