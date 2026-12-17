/** Paise to a price in rupees, for display only. Checkout always charges the price in the database. */
export function formatPrice(paise: number): string {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(paise / 100);
}

/** "49", "49.5" or "49.50" to 4950 paise. Avoids floating point. Returns null if it is not a price. */
export function rupeesToPaise(text: string): number | null {
  const match = /^\s*(\d{1,7})(?:\.(\d{1,2}))?\s*$/.exec(text);
  if (!match) return null;
  return Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** A short, plain name for a kind of document. */
export function kindLabel(kind: string, fileName = ''): string {
  if (kind === 'PDF') return 'PDF';
  if (kind === 'IMAGE') return 'Image';
  if (kind === 'OFFICE') return 'Document';
  const extension = /\.([A-Za-z0-9]{1,5})$/.exec(fileName)?.[1];
  return extension ? extension.toUpperCase() : 'File';
}

export function pageLabel(pageCount: number | null): string | null {
  if (!pageCount) return null;
  return `${pageCount} page${pageCount === 1 ? '' : 's'}`;
}

/** Case-insensitive match of every word typed against the title and description. */
export function matchesSearch(text: string, title: string, description: string): boolean {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const haystack = `${title} ${description}`.toLowerCase();
  return words.every((word) => haystack.includes(word));
}
