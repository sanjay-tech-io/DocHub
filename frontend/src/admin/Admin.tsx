import { useState, type SyntheticEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MAX_ORIGINAL_BYTES, type AdminDocument } from '@docstore/shared';
import {
  ADMIN_BASE,
  adminAction,
  adminDocuments,
  adminLogin,
  adminLogout,
  adminSession,
  ApiError,
  uploadFile,
} from '../api.js';
import { formatPrice, formatSize, rupeesToPaise } from '../format.js';

function message(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong.';
}

function Login({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState('');
  const login = useMutation({ mutationFn: () => adminLogin(password), onSuccess: onDone });
  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    login.mutate();
  };
  return (
    <form onSubmit={submit} className="max-w-sm space-y-3">
      <h2 className="text-xl font-semibold">Seller sign in</h2>
      <label className="block">
        Password
        <input
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(event) => {
            setPassword(event.target.value);
          }}
          className="mt-1 block w-full border p-2"
        />
      </label>
      <button type="submit" disabled={login.isPending} className="rounded border px-4 py-2">
        Sign in
      </button>
      {login.isError && <p role="alert">{message(login.error)}</p>}
    </form>
  );
}

function UploadForm({ onUploaded }: { onUploaded: () => void }) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [price, setPrice] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [progress, setProgress] = useState(0);
  const [problem, setProblem] = useState('');

  const upload = useMutation({
    mutationFn: async () => {
      const pricePaise = rupeesToPaise(price);
      if (!file) throw new Error('Choose a file.');
      if (pricePaise === null || pricePaise < 100)
        throw new Error('Enter a price of at least 1.00.');
      if (file.size > MAX_ORIGINAL_BYTES) throw new Error('The file is larger than 50 MB.');
      return uploadFile(
        { purpose: 'ORIGINAL', fileName: file.name, size: file.size },
        file,
        { title: title.trim() || file.name, description, pricePaise },
        setProgress,
      );
    },
    onSuccess: () => {
      setTitle('');
      setDescription('');
      setPrice('');
      setFile(null);
      setProgress(0);
      setProblem('');
      onUploaded();
    },
    onError: (error) => {
      setProblem(message(error));
      setProgress(0);
    },
  });

  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    upload.mutate();
  };

  return (
    <form onSubmit={submit} className="max-w-lg space-y-3">
      <h2 className="text-xl font-semibold">Upload a document</h2>
      <label className="block">
        Title
        <input
          value={title}
          maxLength={200}
          onChange={(event) => {
            setTitle(event.target.value);
          }}
          className="mt-1 block w-full border p-2"
        />
      </label>
      <label className="block">
        Description
        <textarea
          value={description}
          maxLength={5000}
          onChange={(event) => {
            setDescription(event.target.value);
          }}
          className="mt-1 block w-full border p-2"
        />
      </label>
      <label className="block">
        Price (₹)
        <input
          inputMode="decimal"
          required
          value={price}
          onChange={(event) => {
            setPrice(event.target.value);
          }}
          className="mt-1 block w-full border p-2"
        />
      </label>
      <label className="block">
        File (any type, up to 50 MB)
        <input
          type="file"
          required
          onChange={(event) => {
            setFile(event.target.files?.[0] ?? null);
          }}
          className="mt-1 block w-full"
        />
      </label>
      <button type="submit" disabled={upload.isPending} className="rounded border px-4 py-2">
        {upload.isPending
          ? progress < 100
            ? `Uploading ${progress}%`
            : 'Checking the file…'
          : 'Upload'}
      </button>
      {problem && <p role="alert">{problem}</p>}
    </form>
  );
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
    <label className="block text-sm">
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
      />
      {mutation.isError && <span role="alert"> {message(mutation.error)}</span>}
    </label>
  );
}

function Row({ document, onChange }: { document: AdminDocument; onChange: () => void }) {
  const act = useMutation({
    mutationFn: (action: 'publish' | 'archive' | 'retry-preview') =>
      adminAction(document.id, action),
    onSuccess: onChange,
  });
  const ready = document.previewStatus === 'READY' || document.previewStatus === 'NOT_APPLICABLE';
  return (
    <li className="space-y-1 rounded border p-3">
      <div className="flex gap-3">
        {document.previewPath && (
          <img
            src={`/api${document.previewPath}`}
            alt=""
            className="h-24 w-20 shrink-0 border object-contain"
          />
        )}
        <div>
          <h3 className="font-medium">{document.title}</h3>
          <p className="text-sm">
            {document.kind} · {formatPrice(document.pricePaise)} · {formatSize(document.sizeBytes)}{' '}
            · <strong>{document.status}</strong>
          </p>
          <p className="text-sm">
            Preview: {document.previewStatus}
            {document.pageCount ? ` · ${document.pageCount} pages` : ''}
            {document.hasSellerPreview ? ' · your own preview is used' : ''}
          </p>
          {document.previewError && <p role="alert">{document.previewError}</p>}
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        {document.status !== 'PUBLISHED' && (
          <button
            type="button"
            className="rounded border px-3 py-1"
            disabled={!ready || act.isPending}
            onClick={() => {
              act.mutate('publish');
            }}
          >
            Publish
          </button>
        )}
        {document.status !== 'ARCHIVED' && (
          <button
            type="button"
            className="rounded border px-3 py-1"
            disabled={act.isPending}
            onClick={() => {
              act.mutate('archive');
            }}
          >
            Archive
          </button>
        )}
        {document.previewStatus === 'FAILED' && (
          <button
            type="button"
            className="rounded border px-3 py-1"
            disabled={act.isPending}
            onClick={() => {
              act.mutate('retry-preview');
            }}
          >
            Try the preview again
          </button>
        )}
      </div>
      {document.kind !== 'OTHER' && (
        <ExtraFile
          document={document}
          purpose="PREVIEW_SELLER"
          label="Replace the preview with your own image: "
          accept="image/png,image/jpeg,image/webp"
          onDone={onChange}
        />
      )}
      <ExtraFile
        document={document}
        purpose="SAMPLE"
        label="Free sample file: "
        onDone={onChange}
      />
      {act.isError && <p role="alert">{message(act.error)}</p>}
    </li>
  );
}

function Dashboard({ onSignedOut }: { onSignedOut: () => void }) {
  const client = useQueryClient();
  const list = useQuery({
    queryKey: ['admin-documents'],
    queryFn: adminDocuments,
    // Keep checking while a preview is still being made.
    refetchInterval: (query) =>
      query.state.data?.items.some(
        (d) => d.previewStatus === 'PENDING' || d.previewStatus === 'PROCESSING',
      )
        ? 3_000
        : false,
  });
  const refresh = () => void client.invalidateQueries({ queryKey: ['admin-documents'] });
  const logout = useMutation({ mutationFn: adminLogout, onSuccess: onSignedOut });

  return (
    <div className="space-y-8">
      <p>
        <button
          type="button"
          className="underline"
          onClick={() => {
            logout.mutate();
          }}
        >
          Sign out
        </button>
      </p>
      <UploadForm onUploaded={refresh} />
      <section aria-label="Your documents">
        <h2 className="mb-3 text-xl font-semibold">Your documents</h2>
        {list.isPending && <p role="status">Loading…</p>}
        {list.isError && <p role="alert">{message(list.error)}</p>}
        <ul className="space-y-3">
          {list.data?.items.map((document) => (
            <Row key={document.id} document={document} onChange={refresh} />
          ))}
        </ul>
        {list.data?.items.length === 0 && <p>Nothing uploaded yet.</p>}
      </section>
      <p className="text-xs text-gray-500">Admin requests go through {ADMIN_BASE}.</p>
    </div>
  );
}

export default function Admin() {
  const client = useQueryClient();
  const session = useQuery({
    queryKey: ['admin-session'],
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

  const set = (value: boolean) => {
    client.setQueryData(['admin-session'], value);
  };

  if (session.isPending) return <p role="status">Checking sign in…</p>;
  if (session.isError) return <p role="alert">The seller area could not be reached.</p>;
  if (!session.data)
    return (
      <Login
        onDone={() => {
          set(true);
        }}
      />
    );
  return (
    <Dashboard
      onSignedOut={() => {
        set(false);
      }}
    />
  );
}
