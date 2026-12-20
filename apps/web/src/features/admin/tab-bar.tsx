import { Link } from '@tanstack/react-router';
import { adminNav } from './nav';

/** Phones (below 640 px): the four sections an owner opens most, at the bottom. */
export function TabBar() {
  return (
    <nav
      aria-label="Sections"
      className="fixed inset-x-0 bottom-0 z-20 grid h-16 grid-cols-4 border-t border-border bg-surface px-1 pb-[env(safe-area-inset-bottom)] sm:hidden"
    >
      {adminNav
        .filter((item) => item.tab)
        .map((item) => {
          const Icon = item.icon;
          return (
            <Link
              key={item.to}
              to={item.to}
              activeOptions={{ exact: item.to === '/admin' }}
              activeProps={{ 'aria-current': 'page' }}
              className="press group relative flex flex-col items-center justify-center gap-0.5 text-xs font-medium text-text-secondary no-underline aria-[current=page]:text-text-primary [&>svg]:size-5 [&>svg]:text-text-muted aria-[current=page]:[&>svg]:text-accent"
            >
              <span
                aria-hidden="true"
                className="absolute inset-x-[28%] -top-px hidden h-0.5 rounded-b-sm bg-accent group-aria-[current=page]:block"
              />
              <Icon />
              {item.label}
            </Link>
          );
        })}
    </nav>
  );
}
