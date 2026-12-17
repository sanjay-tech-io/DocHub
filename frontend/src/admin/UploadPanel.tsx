import { useState, type SyntheticEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import { MAX_UPLOAD_BYTES, uploadFile } from '../api.js';
import { formatSize, rupeesToPaise } from '../format.js';
import { Spinner, WarningIcon } from '../icons.js';
import { DropZone } from './DropZone.js';

const field = 'field mt-2';
const area = 'field-area mt-2';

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
      className="space-y-6 rounded-md border border-line bg-card p-6"
      aria-labelledby="upload-heading"
    >
      <h2 id="upload-heading" className="text-xl font-semibold">
        Upload a document
      </h2>
      <DropZone file={file} onFile={setFile} disabled={upload.isPending} />

      <div className="grid gap-4 sm:grid-cols-[1fr_160px]">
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
          className={area}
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
            className="h-2 overflow-hidden rounded-sm bg-line"
          >
            <div
              className="h-full bg-brand transition-[width] duration-200"
              style={{ width: `${progress}%` }}
            />
          </div>
          <p className="mt-2 text-sm text-ink-soft" role="status">
            {checking ? 'Checking the file…' : `Uploading… ${progress}%`}
          </p>
        </div>
      )}

      {problem && (
        <p role="alert" className="alert alert-danger">
          <WarningIcon className="shrink-0" width={16} height={16} />
          {problem}
        </p>
      )}

      <button type="submit" disabled={upload.isPending} className="btn btn-primary btn-lg">
        {upload.isPending && <Spinner />}
        {upload.isPending ? 'Working…' : 'Upload document'}
      </button>
    </form>
  );
}
