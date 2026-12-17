import { lazy, Suspense } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { adminSession, ApiError } from '../api.js';

// The sign-in card and the dashboard are separate downloads: a signed-out visitor never loads the dashboard.
const Login = lazy(() => import('./Login.js'));
const Dashboard = lazy(() => import('./Dashboard.js'));

const SESSION_KEY = ['admin-session'];

function Loading() {
  return (
    <div
      role="status"
      aria-label="Loading"
      className="animate-shimmer mx-auto mt-8 h-48 max-w-md rounded-md bg-line/70"
    />
  );
}

export default function Admin() {
  const client = useQueryClient();
  const session = useQuery({
    queryKey: SESSION_KEY,
    queryFn: async () => {
      try {
        await adminSession();
        return true;
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) return false;
        throw error;
      }
    },
    retry: false,
    staleTime: Infinity,
  });

  const setSignedIn = (value: boolean) => {
    client.setQueryData(SESSION_KEY, value);
  };

  if (session.isPending) return <Loading />;
  if (session.isError) {
    return (
      <div
        role="alert"
        className="mx-auto mt-8 max-w-md rounded-md border border-danger/40 bg-danger-soft p-6"
      >
        <p className="font-semibold text-danger">The seller area could not be reached.</p>
        <button
          type="button"
          onClick={() => void session.refetch()}
          className="btn mt-4 border-ink bg-ink text-on-band hover:bg-ink-soft"
        >
          Try again
        </button>
      </div>
    );
  }

  return (
    <Suspense fallback={<Loading />}>
      {session.data ? (
        <Dashboard
          onSignedOut={() => {
            setSignedIn(false);
          }}
        />
      ) : (
        <Login
          onDone={() => {
            setSignedIn(true);
          }}
        />
      )}
    </Suspense>
  );
}
