import { useState } from 'react';

/** A buy button that only says that nothing can be bought. */
export function SampleBuy({ label, className }: { label: string; className: string }) {
  const [asked, setAsked] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setAsked(true);
        }}
        className={`btn btn-lg w-full ${className}`}
      >
        {label}
      </button>
      <p role="status" className="mt-3 text-sm font-bold">
        {asked ? 'This is a sample. Payments are switched off here.' : ''}
      </p>
    </>
  );
}
