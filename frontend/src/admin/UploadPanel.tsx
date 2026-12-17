import { useState, type SyntheticEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import { MAX_UPLOAD_BYTES, uploadFile } from '../api.js';
import { formatSize, rupeesToPaise } from '../format.js';
import { Spinner, WarningIcon } from '../icons.js';
import { DropZone } from './DropZone.js';

const field =
  'mt-1 block w-full rounded-xl border border-line bg-paper px-3 py-2.5 text-base transition focus:border-brand';

export function UploadPanel({ onUploaded }: { onUploaded: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [price, setPrice] = useState('');
  const [progress, setProgress] = useState(0);
  const [problem, setProblem] = useState('');

  const upload = useMutation({
    mutationFn: () => {
      const pricePaise = rupeesToPaise(price);
      if (!file) throw new Error('Choose a file first.');
      if (pricePaise === null || pricePaise < 100) {
        throw new Error('Enter a price of at least ₹1, like 49 or 49.50.');
      }
      if (file.size > MAX_UPLOAD_BYTES) {
        throw new Error(`That file is ${formatSize(file.size)}. The limit is 50 MB.`);
      }
      setProblem('');
      setProgress(0);
      return uploadFile(
        { purpose: 'ORIGINAL', fileName: file.name, size: file.size },
        file,
        { title: title.trim() || file.name, description, pricePaise },
        setProgress,
      );
    },
    onSuccess: () => {
      setFile(null);
      setTitle('');
      setDescription('');
      setPrice('');
      setProgress(0);
      onUploaded();
    },
    onError: (error) => {
      setProblem(error.message);
      setProgress(0);
    },
  });

  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    if (!upload.isPending) upload.mutate();
  };

  const checking = upload.isPending && progress >= 100;

  return (
    <form
      onSubmit={submit}
      className="space-y-4 rounded-2xl border border-line bg-card p-5 shadow-sm"
      aria-labelledby="upload-heading"
    >
      <h2 id="upload-heading" className="text-xl font-bold">
        Upload a document
      </h2>
      <DropZone file={file} onFile={setFile} disabled={upload.isPending} />

      <div className="grid gap-4 sm:grid-cols-[1fr_10rem]">
        <div>
          <label htmlFor="title" className="text-sm font-semibold">
            Title
          </label>
          <input
            id="title"
            value={title}
            maxLength={200}
            placeholder={file?.name ?? 'Shown to buyers'}
            onChange={(event) => {
              setTitle(event.target.value);
            }}
            className={field}
          />
        </div>
        <div>
          <label htmlFor="price" className="text-sm font-semibold">
            Price (₹)
          </label>
          <input
            id="price"
            inputMode="decimal"
            placeholder="49.00"
            value={price}
            onChange={(event) => {
              setPrice(event.target.value);
            }}
            className={field}
          />
        </div>
      </div>
      <div>
        <label htmlFor="description" className="text-sm font-semibold">
          Description
        </label>
        <textarea
          id="description"
          rows={3}
          maxLength={5000}
          value={description}
          onChange={(event) => {
            setDescription(event.target.value);
          }}
          className={field}
        />
      </div>

      {upload.isPending && (
        <div>
          <div
            role="progressbar"
            aria-label="Upload progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progress}
            className="h-2.5 overflow-hidden rounded-full bg-line"
          >
            <div
              className="h-full rounded-full bg-brand transition-[width] duration-200"
              style={{ width: `${progress}%` }}
            />
          </div>
          <p className="mt-1 text-sm text-ink-soft" role="status">
            {checking ? 'Checking the file…' : `Uploading… ${progress}%`}
          </p>
        </div>
      )}

      {problem && (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-xl bg-danger-soft p-3 text-sm font-medium text-danger"
        >
          <WarningIcon className="mt-0.5 shrink-0" width={18} height={18} />
          {problem}
        </p>
      )}

      <button
        type="submit"
        disabled={upload.isPending}
        className="flex items-center gap-2 rounded-full bg-brand px-6 py-3 font-semibold text-white transition hover:bg-brand-dark active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
      >
        {upload.isPending && <Spinner />}
        {upload.isPending ? 'Working…' : 'Upload document'}
      </button>
    </form>
  );
}
