import { Link } from '@tanstack/react-router';

export function NotFound() {
  return (
    <main className="mx-auto flex max-w-[720px] flex-col gap-3 px-6 py-24">
      <h1 className="text-xl font-semibold">Page not found</h1>
      <p className="text-text-secondary">The address may be mistyped, or the page has moved.</p>
      <p>
        <Link to="/" className="font-medium underline-offset-4 hover:underline">
          Go to the home page
        </Link>
      </p>
    </main>
  );
}
