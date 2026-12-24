/** Shown when the server gave no usable answer. Not the same thing as "not found". */
export function Unreachable({ onRetry }: { onRetry: () => void }) {
  return (
    <div role="alert" className="my-8 rounded-md border border-danger bg-paper p-6">
      <p className="text-lg font-bold text-danger">We can’t reach the server</p>
      <p className="mt-1 text-muted">Check your connection, then try again.</p>
      <button type="button" onClick={onRetry} className="btn btn-teal mt-4">
        Try again
      </button>
    </div>
  );
}
