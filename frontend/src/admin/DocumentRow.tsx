import { useMutation } from '@tanstack/react-query';
import type { AdminDocument } from '@docstore/shared';
import { adminAction, uploadFile } from '../api.js';
import { PreviewImage } from '../components/PreviewImage.js';
import { formatPrice, formatSize, kindLabel, pageLabel } from '../format.js';
import { Spinner, WarningIcon } from '../icons.js';

const badge = 'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold';

const STATUS_STYLE: Record<string, string> = {
  PUBLISHED: 'bg-brand-soft text-brand-dark',
  DRAFT: 'bg-gold-soft text-gold-ink',
  ARCHIVED: 'bg-line text-ink-soft',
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
      return { text: 'Preview ready', busy: false, tone: 'bg-brand-soft text-brand-dark' };
    case 'PENDING':
      return { text: 'Waiting to make a preview', busy: true, tone: 'bg-gold-soft text-gold-ink' };
    case 'PROCESSING':
      return { text: 'Making the preview…', busy: true, tone: 'bg-gold-soft text-gold-ink' };
    case 'FAILED':
      return { text: 'Preview failed', busy: false, tone: 'bg-danger-soft text-danger' };
    default:
      return { text: 'No preview needed', busy: false, tone: 'bg-line text-ink-soft' };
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
          className="mt-1 block w-full text-sm font-normal"
        />
      </label>
      {mutation.isPending && <p className="mt-1 text-sm text-ink-soft">Uploading and checking…</p>}
      {mutation.isError && (
        <p role="alert" className="mt-1 text-sm font-medium text-danger">
          {mutation.error.message}
        </p>
      )}
    </div>
  );
}

const button =
  'rounded-full border px-4 py-1.5 text-sm font-semibold transition active:scale-95 disabled:cursor-not-allowed disabled:opacity-50';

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
    <li className="animate-fade-up rounded-2xl border border-line bg-card p-4 shadow-sm">
      <div className="flex gap-4">
        <PreviewImage
          src={document.previewPath ? `/api${document.previewPath}` : null}
          alt={`Preview of ${document.title}`}
          className="h-28 w-24 shrink-0 rounded-lg border border-line"
          imageClassName="object-cover object-top"
        />
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-base font-semibold">{document.title}</h3>
          <p className="mt-0.5 text-sm text-ink-soft">
            {kindLabel(document.kind, document.fileName)} · {formatSize(document.sizeBytes)}
            {pages ? ` · ${pages}` : ''} ·{' '}
            <span className="font-semibold text-gold-ink">{formatPrice(document.pricePaise)}</span>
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
        <p
          role="alert"
          className="mt-3 flex items-start gap-2 rounded-xl bg-danger-soft p-3 text-sm text-danger"
        >
          <WarningIcon className="mt-0.5 shrink-0" width={18} height={18} />
          {document.previewError}
        </p>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        {document.status !== 'PUBLISHED' && (
          <button
            type="button"
            disabled={!ready || act.isPending}
            title={ready ? undefined : 'The preview must be ready before you can publish'}
            onClick={() => {
              act.mutate('publish');
            }}
            className={`${button} border-brand bg-brand text-white hover:bg-brand-dark`}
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
            className={`${button} border-line hover:border-ink`}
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
            className={`${button} border-line hover:border-ink`}
          >
            Try the preview again
          </button>
        )}
      </div>
      {act.isError && (
        <p role="alert" className="mt-2 text-sm font-medium text-danger">
          {act.error.message}
        </p>
      )}

      <details className="mt-3 text-sm">
        <summary className="cursor-pointer font-semibold text-brand-dark">More options</summary>
        <div className="mt-3 space-y-4">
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
