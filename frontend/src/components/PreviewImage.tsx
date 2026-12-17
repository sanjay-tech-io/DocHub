import { useState } from 'react';
import { LockIcon } from '../icons.js';

/**
 * A preview with a placeholder while it loads and a calm fallback if it cannot. The box keeps
 * its shape either way, so nothing jumps around when the image arrives.
 */
export function PreviewImage({
  src,
  alt,
  className = '',
  imageClassName = '',
  eager = false,
}: {
  src: string | null;
  alt: string;
  className?: string;
  imageClassName?: string;
  eager?: boolean;
}) {
  const [state, setState] = useState<'loading' | 'ready' | 'error'>(src ? 'loading' : 'error');

  return (
    <div className={`relative overflow-hidden bg-brand-soft/50 ${className}`}>
      {state === 'loading' && <div className="animate-shimmer absolute inset-0 bg-line/70" />}
      {state === 'error' || !src ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 text-sm text-ink-soft">
          <LockIcon className="text-gold" width={24} height={24} />
          <span>No preview image</span>
        </div>
      ) : (
        <img
          ref={(element) => {
            // A cached image can finish before React is listening.
            if (element?.complete && element.naturalWidth > 0) setState('ready');
          }}
          src={src}
          alt={alt}
          decoding="async"
          loading={eager ? 'eager' : 'lazy'}
          onLoad={() => {
            setState('ready');
          }}
          onError={() => {
            setState('error');
          }}
          className={`h-full w-full transition-opacity duration-300 ${state === 'ready' ? 'opacity-100' : 'opacity-0'} ${imageClassName}`}
        />
      )}
    </div>
  );
}
