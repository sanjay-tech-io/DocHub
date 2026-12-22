/** The mark and the word DocStore. `onTeal` swaps the colours for teal backgrounds. */
export function Logo({ onTeal = false }: { onTeal?: boolean }) {
  return (
    <a
      href="#/"
      className={`inline-flex min-h-11 items-center gap-2 font-serif text-xl font-bold ${onTeal ? 'text-cream' : 'text-teal'}`}
    >
      <svg viewBox="0 0 32 32" width="28" height="28" aria-hidden="true" focusable="false">
        <rect
          x="5"
          y="3"
          width="20"
          height="26"
          rx="4"
          className={onTeal ? 'fill-cream' : 'fill-teal'}
        />
        <rect x="10" y="9" width="10" height="2" className={onTeal ? 'fill-teal' : 'fill-cream'} />
        <rect x="10" y="14" width="10" height="2" className={onTeal ? 'fill-teal' : 'fill-cream'} />
        <rect x="10" y="19" width="6" height="2" className="fill-orange" />
      </svg>
      DocStore
    </a>
  );
}
