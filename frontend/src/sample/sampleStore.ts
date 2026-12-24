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
  description: string;
  /** Only for files measured in pages. */
  pages?: number;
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
    description:
      'A set of contract, scope and payment-term templates for freelance work. Edit the wording to suit each client before you send it.',
    pages: 24,
  },
  {
    id: 'planner',
    title: 'Content Planner',
    type: 'Spreadsheet · 6 tabs',
    price: '₹499',
    cover: 'orange',
    description:
      'A spreadsheet for planning posts, topics and publishing dates. Each tab covers one part of the routine, from ideas to the calendar.',
  },
  {
    id: 'brand',
    title: 'Brand Identity Workbook',
    type: 'PDF · 36 pages',
    price: '₹1,199',
    cover: 'sand',
    description:
      'A workbook of prompts and worksheets for describing a brand. Work through it on your own or together with a client.',
    pages: 36,
  },
  {
    id: 'pitch',
    title: 'Pitch Deck Template',
    type: 'Presentation · 18 slides',
    price: '₹999',
    cover: 'teal',
    description:
      'A slide template for presenting an idea or a service. Replace the placeholder text and colours with your own.',
  },
  {
    id: 'invoice',
    title: 'Invoice and Proposal Pack',
    type: 'Word · 12 pages',
    price: '₹599',
    cover: 'orange',
    description:
      'Invoice and proposal layouts in an editable document. Fill in your details once and reuse them for new work.',
    pages: 12,
  },
  {
    id: 'email',
    title: 'Email Templates Pack',
    type: 'Word · 10 templates',
    price: '₹699',
    cover: 'sand',
    description:
      'Ready-to-edit emails for common freelance situations, such as following up and confirming scope. Copy one, adjust the details and send it.',
  },
];

/** Cream on teal, teal on orange and sand. */
export const COVER_STYLE: Record<Cover, string> = {
  teal: 'bg-teal text-cream',
  orange: 'bg-orange text-teal',
  sand: 'bg-sand text-teal',
};

export interface SampleSession {
  id: string;
  title: string;
  description: string;
  duration: string;
  price: string;
  /** Which slots look booked: for each of the three days, indexes into SLOT_TIMES. */
  taken: readonly (readonly number[])[];
}

/** Sample sessions. Only the ones the dashboard prototype lists as active. */
export const SESSIONS: readonly SampleSession[] = [
  {
    id: 'strategy',
    title: 'Strategy call',
    description: 'A focused call to review your plan and decide your next steps.',
    duration: '45 min',
    price: '₹1,500',
    taken: [[1], [2], [0, 3]],
  },
  {
    id: 'portfolio',
    title: 'Portfolio review',
    description: 'Share your portfolio and get specific feedback on what to change.',
    duration: '45 min',
    price: '₹1,500',
    taken: [[0, 2], [3], [1]],
  },
];

export const SLOT_TIMES = ['10:00', '11:30', '14:00', '17:00'] as const;
