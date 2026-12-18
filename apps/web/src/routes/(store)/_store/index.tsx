import { createFileRoute } from '@tanstack/react-router';
import { StoreHome } from '../../../features/store/store-home';

export const Route = createFileRoute('/(store)/_store/')({
  head: () => ({ meta: [{ title: 'Your store' }] }),
  component: () => <StoreHome storeName="Your store" />,
});
