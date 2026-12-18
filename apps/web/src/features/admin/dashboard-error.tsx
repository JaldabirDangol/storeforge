import { Banner, Button } from '@storeforge/ui';
import { useRouter, type ErrorComponentProps } from '@tanstack/react-router';
import { forgetStaffSession } from '../auth/session';

/** Shown when the dashboard cannot load (usually: the API cannot be reached). */
export function DashboardError({ reset }: ErrorComponentProps) {
  const router = useRouter();
  return (
    <main id="main" className="mx-auto flex max-w-180 flex-col gap-4 px-4 py-24">
      <h1 className="text-xl font-semibold">The dashboard could not load</h1>
      <Banner tone="danger" title="We could not reach StoreForge">
        Check your connection. If it keeps happening, the server may be restarting; try again in a
        minute.
      </Banner>
      <div>
        <Button
          variant="primary"
          onClick={() => {
            forgetStaffSession();
            reset();
            void router.invalidate();
          }}
        >
          Try again
        </Button>
      </div>
    </main>
  );
}
