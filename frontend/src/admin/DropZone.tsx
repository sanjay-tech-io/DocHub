import { useState, type DragEvent } from 'react';
import { formatSize } from '../format.js';
import { CheckIcon, UploadIcon } from '../icons.js';

/**
 * The whole box is one label around a hidden file input, so clicking anywhere in it (or pressing
 * Enter or Space while it has focus) opens the file picker. Dropping a file on it works too.
 */
export function DropZone({
  file,
  onFile,
  disabled = false,
}: {
  file: File | null;
  onFile: (file: File) => void;
  disabled?: boolean;
}) {
  const [dragging, setDragging] = useState(false);

  const drop = (event: DragEvent) => {
    event.preventDefault();
    setDragging(false);
    if (disabled) return;
    const dropped = event.dataTransfer.files[0];
    if (dropped) onFile(dropped);
  };

  return (
    <label
      onDragOver={(event) => {
        event.preventDefault();
        if (!disabled) setDragging(true);
      }}
      onDragLeave={() => {
        setDragging(false);
      }}
      onDrop={drop}
      className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed p-8 text-center transition has-[:focus-visible]:outline has-[:focus-visible]:outline-[3px] has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand ${
        dragging
          ? 'border-brand bg-brand-soft'
          : file
            ? 'border-brand/50 bg-brand-soft/40'
            : 'border-line bg-card hover:border-brand hover:bg-brand-soft/30'
      } ${disabled ? 'pointer-events-none opacity-60' : ''}`}
    >
      <input
        type="file"
        className="sr-only"
        disabled={disabled}
        onChange={(event) => {
          const chosen = event.target.files?.[0];
          if (chosen) onFile(chosen);
          // Choosing the same file again should still count.
          event.target.value = '';
        }}
      />
      {file ? (
        <>
          <span className="flex size-10 items-center justify-center rounded-full bg-brand text-white">
            <CheckIcon />
          </span>
          <span className="max-w-full break-all text-base font-semibold">{file.name}</span>
          <span className="text-sm text-ink-soft">
            {formatSize(file.size)} · click or drop to choose a different file
          </span>
        </>
      ) : (
        <>
          <span className="flex size-12 items-center justify-center rounded-full bg-brand-soft text-brand-dark">
            <UploadIcon width={26} height={26} />
          </span>
          <span className="text-base font-semibold">
            {dragging ? 'Drop the file to select it' : 'Drop a file here, or click to choose one'}
          </span>
          <span className="text-sm text-ink-soft">Any file type, up to 50 MB</span>
        </>
      )}
    </label>
  );
}
