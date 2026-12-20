import { createFileRoute, notFound } from '@tanstack/react-router';
import { CollectionView } from '../../../features/store/collection-page';
import { ListingSkeleton } from '../../../features/store/loading';
import { PageNotFound, PageUnavailable } from '../../../features/store/store-errors';
import { storeOrigin } from '../../../features/store/store-origin';
import { getCollectionPage } from '../../../server/store-pages';

export const Route = createFileRoute('/(store)/_store/collections/$slug')({
  loader: async ({ params }) => {
    const result = await getCollectionPage({ data: { slug: params.slug } });
    if (result.status === 'not-found') throw notFound();
    if (result.status === 'unavailable') throw new Error('collection unavailable');
    return result.data;
  },
  head: ({ loaderData, params, matches }) => ({
    meta: loaderData ? [{ title: loaderData.collection.name }] : [],
    links: [{ rel: 'canonical', href: `${storeOrigin(matches)}/collections/${params.slug}` }],
  }),
  notFoundComponent: PageNotFound,
  errorComponent: PageUnavailable,
  pendingComponent: () => <ListingSkeleton label="Loading products" />,
  component: Collection,
});

function Collection() {
  return <CollectionView page={Route.useLoaderData()} />;
}
