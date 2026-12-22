import { useMutation } from '@tanstack/react-query';
import type { AdminDocument } from '@docstore/shared';
import { adminAction, uploadFile } from '../api.js';
import { PreviewImage } from '../components/PreviewImage.js';
import { formatPrice, formatSize, kindLabel, pageLabel } from '../format.js';
import { Spinner, WarningIcon } from '../icons.js';

const badge = 'badge';

const STATUS_STYLE: Record<string, string> = {
  PUBLISHED: 'border border-success bg-paper text-success',
  DRAFT: 'bg-orange text-teal',
  ARCHIVED: 'bg-sand text-muted',
};
const STATUS_TEXT: Record<string, string> = {
  PUBLISHED: 'Published',
  DRAFT: 'Draft',
  ARCHIVED: 'Archived',
};

export function previewText(document: AdminDocument): {
  text: string;
  busy: boolean;
  tone: string;
} {
  switch (document.previewStatus) {
    case 'READY':
      return {
        text: 'Preview ready',
        busy: false,
        tone: 'border border-success bg-paper text-success',
      };
    case 'PENDING':
      return { text: 'Waiting to make a preview', busy: true, tone: 'bg-orange text-teal' };
    case 'PROCESSING':
      return { text: 'Making the preview…', busy: true, tone: 'bg-orange text-teal' };
    case 'FAILED':
      return {
        text: 'Preview failed',
        busy: false,
        tone: 'border border-danger bg-paper text-danger',
      };
    default:
      return { text: 'No preview needed', busy: false, tone: 'bg-line text-muted' };
  }
}

function ExtraFile({
  document,
  purpose,
  label,
  accept,
  onDone,
}: {
  document: AdminDocument;
  purpose: 'PREVIEW_SELLER' | 'SAMPLE';
  label: string;
  accept?: string;
  onDone: () => void;
}) {
  const mutation = useMutation({
    mutationFn: (file: File) =>
      uploadFile(
        { purpose, fileName: file.name, size: file.size, documentId: document.id },
        file,
        {},
        () => undefined,
      ),
    onSuccess: onDone,
  });
  return (
    <div>
      <label className="block text-sm font-semibold">
        {label}
        <input
          type="file"
          {...(accept ? { accept } : {})}
          disabled={mutation.isPending}
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) mutation.mutate(file);
            event.target.value = '';
          }}
          className="mt-2 block w-full text-sm font-normal"
        />
      </label>
      {mutation.isPending && <p className="mt-2 text-sm text-muted">Uploading and checking…</p>}
      {mutation.isError && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {mutation.error.message}
        </p>
      )}
    </div>
  );
}

const button = 'btn';

export function DocumentRow({
  document,
  onChange,
}: {
  document: AdminDocument;
  onChange: () => void;
}) {
  const act = useMutation({
    mutationFn: (action: 'publish' | 'archive' | 'retry-preview') =>
      adminAction(document.id, action),
    onSuccess: onChange,
  });
  const ready = document.previewStatus === 'READY' || document.previewStatus === 'NOT_APPLICABLE';
  const preview = previewText(document);
  const pages = pageLabel(document.pageCount);

  return (
    <li className="animate-fade-up rounded-md border border-line bg-paper p-4">
      <div className="flex gap-4">
        <PreviewImage
          src={document.previewPath ? `/api${document.previewPath}` : null}
          alt={`Preview of ${document.title}`}
          className="h-32 w-24 shrink-0 rounded-sm border border-line"
          imageClassName="object-cover object-top"
        />
        <div className="min-w-0 flex-1">
          <h3 className="truncate font-serif text-base font-bold">{document.title}</h3>
          <p className="mt-1 text-sm text-muted">
            {kindLabel(document.kind, document.fileName)} · {formatSize(document.sizeBytes)}
            {pages ? ` · ${pages}` : ''} ·{' '}
            <span className="rounded-sm bg-orange px-1 font-semibold text-teal">
              {formatPrice(document.pricePaise)}
            </span>
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <span className={`${badge} ${STATUS_STYLE[document.status] ?? ''}`}>
              {STATUS_TEXT[document.status] ?? document.status}
            </span>
            <span className={`${badge} ${preview.tone}`}>
              {preview.busy && <Spinner width={12} height={12} />}
              {preview.text}
              {document.hasSellerPreview && document.previewStatus === 'READY' ? ' (yours)' : ''}
            </span>
          </div>
        </div>
      </div>

      {document.previewError && (
        <p role="alert" className="alert alert-danger mt-4">
          <WarningIcon className="shrink-0" width={16} height={16} />
          {document.previewError}
        </p>
      )}

      <div className="mt-4 flex flex-wrap gap-2">
        {document.status !== 'PUBLISHED' && (
          <button
            type="button"
            disabled={!ready || act.isPending}
            title={ready ? undefined : 'The preview must be ready before you can publish'}
            onClick={() => {
              act.mutate('publish');
            }}
            className={`${button} btn-primary`}
          >
            Publish
          </button>
        )}
        {document.status !== 'ARCHIVED' && (
          <button
            type="button"
            disabled={act.isPending}
            onClick={() => {
              act.mutate('archive');
            }}
            className={`${button} btn-secondary`}
          >
            Archive
          </button>
        )}
        {document.previewStatus === 'FAILED' && (
          <button
            type="button"
            disabled={act.isPending}
            onClick={() => {
              act.mutate('retry-preview');
            }}
            className={`${button} btn-secondary`}
          >
            Try the preview again
          </button>
        )}
      </div>
      {act.isError && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {act.error.message}
        </p>
      )}

      <details className="mt-4 text-sm">
        <summary className="cursor-pointer font-semibold text-teal underline">More options</summary>
        <div className="mt-4 space-y-4">
          {document.kind !== 'OTHER' && (
            <ExtraFile
              document={document}
              purpose="PREVIEW_SELLER"
              label="Use your own preview image (PNG, JPEG or WebP)"
              accept="image/png,image/jpeg,image/webp"
              onDone={onChange}
            />
          )}
          <ExtraFile
            document={document}
            purpose="SAMPLE"
            label="Free sample file for buyers"
            onDone={onChange}
          />
        </div>
      </details>
    </li>
  );
}
