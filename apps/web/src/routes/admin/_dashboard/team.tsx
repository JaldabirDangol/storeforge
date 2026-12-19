import { createFileRoute } from '@tanstack/react-router';
import { TeamPage } from '../../../features/team/team-page';

export const Route = createFileRoute('/admin/_dashboard/team')({
  head: () => ({ meta: [{ title: 'Team · StoreForge' }] }),
  component: () => <TeamPage />,
});
