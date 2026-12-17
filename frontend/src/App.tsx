import { useQuery } from '@tanstack/react-query';
import { fetchHealth } from './api.js';

export function App() {
  const health = useQuery({ queryKey: ['health'], queryFn: ({ signal }) => fetchHealth(signal) });

  let status = 'Checking the API…';
  if (health.isSuccess) status = 'API is up';
  if (health.isError) status = 'API is unreachable';

  return (
    <main className="mx-auto max-w-xl p-6">
      <h1 className="text-2xl font-semibold">DocStore</h1>
      <p role="status" className="mt-4">
        {status}
      </p>
    </main>
  );
}
