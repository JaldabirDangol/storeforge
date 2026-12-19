import { createFileRoute, notFound, useNavigate } from '@tanstack/react-router';
import { CategoryView } from '../../../features/store/category-page';
import { parseListingSearch } from '../../../features/store/listing';
import { PageNotFound, PageUnavailable } from '../../../features/store/store-errors';
import { getCategoryPage } from '../../../server/store-pages';

import { storeOrigin } from '../../../features/store/store-origin';

export const Route = createFileRoute('/(store)/_store/c/$slug')({
  validateSearch: parseListingSearch,
  loaderDeps: ({ search }) => search,
  loader: async ({ params, deps }) => {
    const result = await getCategoryPage({ data: { slug: params.slug, search: deps } });
    if (result.status === 'not-found') throw notFound();
    if (result.status === 'unavailable') throw new Error('category unavailable');
    return result.data;
  },
  head: ({ loaderData, params, matches }) => ({
    meta: loaderData
      ? [
          { title: loaderData.category.name },
          ...(loaderData.category.description
            ? [{ name: 'description', content: loaderData.category.description.slice(0, 160) }]
            : []),
        ]
      : [],
    links: [{ rel: 'canonical', href: `${storeOrigin(matches)}/c/${params.slug}` }],
  }),
  notFoundComponent: PageNotFound,
  errorComponent: PageUnavailable,
  component: Category,
});

function Category() {
  const page = Route.useLoaderData();
  const search = Route.useSearch();
  const { slug } = Route.useParams();
  const navigate = useNavigate({ from: Route.fullPath });
  return (
    <CategoryView
      page={page}
      search={search}
      onSearchChange={(next) => void navigate({ search: next, resetScroll: false })}
      loadMore={async (cursor) => {
        const result = await getCategoryPage({ data: { slug, search: { ...search, cursor } } });
        return result.status === 'ok' ? result.data : null;
      }}
    />
  );
}
