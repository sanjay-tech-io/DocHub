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
    <div className="space-y-8 py-8">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-3xl font-bold">Seller dashboard</h1>
        <button
          type="button"
          disabled={logout.isPending}
          onClick={() => {
            logout.mutate();
          }}
          className="btn btn-secondary shrink-0 whitespace-nowrap"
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
              className="animate-shimmer h-32 rounded-md bg-line/70"
            />
          )}
          {list.isError && (
            <p role="alert" className="alert alert-danger items-center">
              <WarningIcon /> Your documents could not be loaded.
            </p>
          )}
          {list.data?.items.length === 0 && (
            <p className="rounded-md border border-dashed border-line bg-paper p-8 text-center text-muted">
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
