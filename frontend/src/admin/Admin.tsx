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
      className="animate-shimmer mx-auto mt-10 h-48 max-w-md rounded-2xl bg-line/70"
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
        className="mx-auto mt-10 max-w-md rounded-2xl border border-danger/30 bg-danger-soft p-6"
      >
        <p className="font-semibold text-danger">The seller area could not be reached.</p>
        <button
          type="button"
          onClick={() => void session.refetch()}
          className="mt-3 rounded-full bg-ink px-4 py-2 text-sm font-semibold text-white active:scale-95"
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
