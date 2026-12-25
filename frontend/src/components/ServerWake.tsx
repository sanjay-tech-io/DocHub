import { useCallback, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { isWaking, subscribeWake } from '../wake.js';

export const RETRY_EVERY_MS = 5_000;
/** About two minutes of automatic retries; after that only the button. */
const AUTOMATIC_RETRIES = 24;

/**
 * Shows the wake-up message in place of a page that reads from the API. The page stays mounted
 * (only hidden), so nothing typed or remembered is lost, and appears once the server answers.
 */
export function ServerWake({ children }: { children: ReactNode }) {
  const waking = useSyncExternalStore(subscribeWake, isWaking);
  const client = useQueryClient();
  const [gaveUp, setGaveUp] = useState(false);

  // A request already on its way is left alone: it may be the one the server is about to answer.
  const retry = useCallback(() => {
    void client.refetchQueries({ type: 'active' }, { cancelRefetch: false });
  }, [client]);

  useEffect(() => {
    if (!waking) return;
    let count = 0;
    const timer = setInterval(() => {
      retry();
      count += 1;
      if (count >= AUTOMATIC_RETRIES) {
        clearInterval(timer);
        setGaveUp(true);
      }
    }, RETRY_EVERY_MS);
    return () => {
      clearInterval(timer);
      setGaveUp(false);
    };
  }, [waking, retry]);

  return (
    <>
      {waking && (
        <div
          role="status"
          className="mx-auto my-8 max-w-xl rounded-md border border-line bg-paper p-6"
        >
          <p className="text-lg font-bold text-teal">
            The server is waking up, this can take up to a minute
          </p>
          <p className="mt-1 text-muted">
            {gaveUp
              ? 'It is taking longer than usual. Check your connection, then try again.'
              : 'This page will appear by itself.'}
          </p>
          <button type="button" onClick={retry} className="btn btn-teal mt-4">
            Try again
          </button>
        </div>
      )}
      <div hidden={waking}>{children}</div>
    </>
  );
}
