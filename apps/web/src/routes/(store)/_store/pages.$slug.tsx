import { createFileRoute, notFound } from '@tanstack/react-router';
import { ContentPage } from '../../../features/store/content-page';
import { PageNotFound, PageUnavailable } from '../../../features/store/store-errors';
import { storeOrigin } from '../../../features/store/store-origin';
import { getContentPage } from '../../../server/store-pages';

export const Route = createFileRoute('/(store)/_store/pages/$slug')({
  loader: async ({ params }) => {
    const result = await getContentPage({ data: { slug: params.slug } });
    if (result.status === 'not-found') throw notFound();
    if (result.status === 'unavailable') throw new Error('page unavailable');
    return result.data;
  },
  head: ({ loaderData, params, matches }) => ({
    meta: loaderData ? [{ title: loaderData.title }] : [],
    links: [{ rel: 'canonical', href: `${storeOrigin(matches)}/pages/${params.slug}` }],
  }),
  notFoundComponent: PageNotFound,
  errorComponent: PageUnavailable,
  component: ContentRoute,
});

function ContentRoute() {
  return <ContentPage page={Route.useLoaderData()} />;
}
