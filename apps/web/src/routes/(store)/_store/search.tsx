import { createFileRoute, getRouteApi, useNavigate } from '@tanstack/react-router';
import { parseListingSearch } from '../../../features/store/listing';
import { SearchView } from '../../../features/store/search-page';
import { ListingSkeleton } from '../../../features/store/loading';
import { PageUnavailable } from '../../../features/store/store-errors';
import { getSearchPage } from '../../../server/store-pages';

const layout = getRouteApi('/(store)/_store');

export const Route = createFileRoute('/(store)/_store/search')({
  validateSearch: parseListingSearch,
  loaderDeps: ({ search }) => search,
  loader: async ({ deps }) => {
    const result = await getSearchPage({ data: deps });
    if (result.status !== 'ok') throw new Error('search unavailable');
    return result.data;
  },
  head: () => ({
    meta: [{ title: 'Search' }, { name: 'robots', content: 'noindex' }],
  }),
  errorComponent: PageUnavailable,
  pendingComponent: () => <ListingSkeleton label="Searching" />,
  component: Search,
});

function Search() {
  const store = layout.useLoaderData();
  const search = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  return (
    <SearchView
      page={Route.useLoaderData()}
      search={search}
      categories={store.categories}
      onSearchChange={(next) => void navigate({ search: next })}
      loadMore={async (cursor) => {
        const result = await getSearchPage({ data: { ...search, cursor } });
        return result.status === 'ok' ? result.data : null;
      }}
    />
  );
}
