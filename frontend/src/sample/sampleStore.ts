/**
 * SAMPLE DATA for the sample storefront at #/sample. None of it is real: no real creator, product,
 * price, booking or sale. Nothing here is sent to or read from the backend.
 */

export type Cover = 'teal' | 'orange' | 'sand';

export interface SampleProduct {
  id: string;
  title: string;
  type: string;
  price: string;
  cover: Cover;
}

export const CREATOR = {
  name: 'Sample Creator Studio',
  initial: 'S',
  tagline:
    'Templates and practical guides for freelancers, plus one-hour sessions to talk through your work.',
} as const;

export const PRODUCTS: readonly [SampleProduct, ...SampleProduct[]] = [
  {
    id: 'contract',
    title: 'Freelance Contract Kit',
    type: 'PDF · 24 pages',
    price: '₹799',
    cover: 'teal',
  },
  {
    id: 'planner',
    title: 'Content Planner',
    type: 'Spreadsheet · 6 tabs',
    price: '₹499',
    cover: 'orange',
  },
  {
    id: 'brand',
    title: 'Brand Identity Workbook',
    type: 'PDF · 36 pages',
    price: '₹1,199',
    cover: 'sand',
  },
  {
    id: 'pitch',
    title: 'Pitch Deck Template',
    type: 'Presentation · 18 slides',
    price: '₹999',
    cover: 'teal',
  },
  {
    id: 'invoice',
    title: 'Invoice and Proposal Pack',
    type: 'Word · 12 pages',
    price: '₹599',
    cover: 'orange',
  },
  {
    id: 'email',
    title: 'Email Templates Pack',
    type: 'Word · 10 templates',
    price: '₹699',
    cover: 'sand',
  },
];

/** Cream on teal, teal on orange and sand. */
export const COVER_STYLE: Record<Cover, string> = {
  teal: 'bg-teal text-cream',
  orange: 'bg-orange text-teal',
  sand: 'bg-sand text-teal',
};

export const SESSION = {
  title: 'Strategy call',
  details: '45 minutes · private video room · times in IST',
  length: '45 minutes',
  price: '₹1,500',
} as const;

export const SLOT_TIMES = ['10:00', '11:30', '14:00', '17:00'] as const;

/** Which slots look booked, by position: for each of the three days, indexes into SLOT_TIMES. */
export const TAKEN: readonly (readonly number[])[] = [[1], [2], [0, 3]];
