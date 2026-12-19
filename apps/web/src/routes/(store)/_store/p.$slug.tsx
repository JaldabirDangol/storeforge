import { createFileRoute, getRouteApi, notFound } from '@tanstack/react-router';
import { ProductView } from '../../../features/store/product-page';
import { PageNotFound, PageUnavailable } from '../../../features/store/store-errors';
import { getProduct } from '../../../server/store-pages';

const layout = getRouteApi('/(store)/_store');

import { storeOrigin } from '../../../features/store/store-origin';

export const Route = createFileRoute('/(store)/_store/p/$slug')({
  loader: async ({ params }) => {
    const result = await getProduct({ data: { slug: params.slug } });
    if (result.status === 'not-found') throw notFound();
    if (result.status === 'unavailable') throw new Error('product unavailable');
    return result.data;
  },
  head: ({ loaderData, params, matches }) => {
    const description = loaderData?.seoDescription ?? loaderData?.description?.slice(0, 160);
    return {
      meta: loaderData
        ? [
            { title: loaderData.seoTitle ?? loaderData.title },
            ...(description ? [{ name: 'description', content: description }] : []),
          ]
        : [],
      links: [{ rel: 'canonical', href: `${storeOrigin(matches)}/p/${params.slug}` }],
    };
  },
  notFoundComponent: PageNotFound,
  errorComponent: PageUnavailable,
  component: ProductRoute,
});

function ProductRoute() {
  const store = layout.useLoaderData();
  const product = Route.useLoaderData();
  return <ProductView key={product.slug} product={product} returnsUrl={store.returnsUrl} />;
}
