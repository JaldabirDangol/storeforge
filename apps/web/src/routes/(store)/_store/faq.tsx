import { createFileRoute } from '@tanstack/react-router';
import { FaqPage } from '../../../features/store/faq-page';
import { PageUnavailable } from '../../../features/store/store-errors';
import { storeOrigin } from '../../../features/store/store-origin';
import { getFaq } from '../../../server/store-pages';

export const Route = createFileRoute('/(store)/_store/faq')({
  loader: async () => {
    const result = await getFaq();
    if (result.status !== 'ok') throw new Error('faq unavailable');
    return result.data;
  },
  head: ({ matches }) => ({
    meta: [{ title: 'Frequently asked questions' }],
    links: [{ rel: 'canonical', href: `${storeOrigin(matches)}/faq` }],
  }),
  errorComponent: PageUnavailable,
  component: () => <FaqPage faq={Route.useLoaderData()} />,
});
