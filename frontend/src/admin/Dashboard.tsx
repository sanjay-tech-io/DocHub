import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { adminDocuments, adminLogout } from '../api.js';
import { WarningIcon } from '../icons.js';
import { DocumentRow } from './DocumentRow.js';
import { UploadPanel } from './UploadPanel.js';

export default function Dashboard({ onSignedOut }: { onSignedOut: () => void }) {
  const client = useQueryClient();
  const list = useQuery({
    queryKey: ['admin-documents'],
    queryFn: adminDocuments,
    // Keep checking while a preview is still being made.
    refetchInterval: (query) =>
      query.state.data?.items.some(
        (item) => item.previewStatus === 'PENDING' || item.previewStatus === 'PROCESSING',
      )
        ? 3_000
        : false,
  });
  const refresh = () => void client.invalidateQueries({ queryKey: ['admin-documents'] });
  const logout = useMutation({ mutationFn: adminLogout, onSuccess: onSignedOut });

  return (
    <div className="space-y-8 py-6">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-3xl font-extrabold">Seller dashboard</h1>
        <button
          type="button"
          disabled={logout.isPending}
          onClick={() => {
            logout.mutate();
          }}
          className="rounded-full border border-line px-4 py-1.5 text-sm font-semibold transition hover:border-ink active:scale-95"
        >
          Sign out
        </button>
      </div>

      <UploadPanel onUploaded={refresh} />

      <section aria-labelledby="docs-heading">
        <h2 id="docs-heading" className="text-xl font-bold">
          Your documents
        </h2>
        <div className="mt-4">
          {list.isPending && (
            <div
              role="status"
              aria-label="Loading your documents"
              className="animate-shimmer h-32 rounded-2xl bg-line/70"
            />
          )}
          {list.isError && (
            <p
              role="alert"
              className="flex items-center gap-2 rounded-xl bg-danger-soft p-3 font-medium text-danger"
            >
              <WarningIcon /> Your documents could not be loaded.
            </p>
          )}
          {list.data?.items.length === 0 && (
            <p className="rounded-2xl border border-dashed border-line bg-card p-8 text-center text-ink-soft">
              Nothing uploaded yet. Drop your first file in the box above.
            </p>
          )}
          <ul className="space-y-4">
            {list.data?.items.map((item) => (
              <DocumentRow key={item.id} document={item} onChange={refresh} />
            ))}
          </ul>
        </div>
      </section>
    </div>
  );
}
