import { createFileRoute } from '@tanstack/react-router';
import { WishlistView } from '../../../features/store/wishlist-page';

export const Route = createFileRoute('/(store)/_store/wishlist')({
  head: () => ({ meta: [{ title: 'Wishlist' }, { name: 'robots', content: 'noindex' }] }),
  component: WishlistView,
});
